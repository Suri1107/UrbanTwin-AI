"""Keyless Namma Metro topology, from the public Reclaim City GTFS archive."""

import csv
import hashlib
import io
import json
import os
import re
import tempfile
import threading
import zipfile
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from math import hypot
from pathlib import Path
from time import monotonic
from urllib.request import Request, urlopen

from fastapi import APIRouter, BackgroundTasks, Response

from app.city_tiles import BOUNDS, archive_dir

router = APIRouter(prefix="/api/v1/city", tags=["spatial"])
URL = "https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/karnataka/bengaluru/metro.zip"
IST = timezone(timedelta(hours=5, minutes=30))
MAX_BYTES = 12_000_000
MIN_STOPS = {"purple": 37, "green": 32, "yellow": 16, "pink": 6}
LOCK = threading.Lock()
_retry_after = 0.0
_busy = False


def location(row, prefix):
    x, y = float(row[prefix + "_lon"]), float(row[prefix + "_lat"])
    if not (BOUNDS[0] <= x <= BOUNDS[2] and BOUNDS[1] <= y <= BOUNDS[3]):
        raise ValueError("Point outside the Bengaluru map")
    return [x, y]


def parse(raw, now):
    """Keep the full scheduled service in one direction, merging platform IDs."""
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        def rows(name):
            info = archive.getinfo(name + ".txt")
            if info.file_size > 32_000_000:
                raise ValueError("Oversized GTFS table")
            with archive.open(info) as f:
                yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))

        info = next(rows("feed_info"))
        day = now.astimezone(IST).date()
        start, end = [datetime.strptime(info["feed_" + k + "_date"], "%Y%m%d").date()
                      for k in ("start", "end")]
        if not start <= day <= end:
            raise ValueError("Feed outside its advertised service period")
        routes = {r["route_id"]: r for r in rows("routes")
                  if r["agency_id"] == "bmrcl" and r["route_type"] == "1"}
        stops = {s["stop_id"]: s for s in rows("stops")}
        services = {s["service_id"] for s in rows("calendar")
                    if s["start_date"] <= day.strftime("%Y%m%d") <= s["end_date"]}
        trips = {t["trip_id"]: t for t in rows("trips")
                 if t["route_id"] in routes and t["service_id"] in services}
        calls = defaultdict(list)
        for s in rows("stop_times"):
            if s["trip_id"] in trips:
                calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"]))
        shapes = defaultdict(list)
        for r in rows("shapes"):
            shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]), location(r, "shape_pt")))

    stations, lines = {}, []
    for key, route in routes.items():
        candidates = [t for t in trips.values() if t["route_id"] == key and calls[t["trip_id"]]]
        trip = max(candidates, key=lambda t: (len(calls[t["trip_id"]]), t["direction_id"] == "0"))
        path = [p for _, p in sorted(shapes[trip["shape_id"]])]
        ids, indices = [], []
        if not re.fullmatch("[0-9A-Fa-f]{6}", route["route_color"]):
            raise ValueError("Invalid line colour")
        for _, platform in sorted(calls[trip["trip_id"]]):
            station = stops[platform]["parent_station"] or platform
            stop = stops[station]
            point = location(stop, "stop")
            if not stop["stop_name"].strip() or station in ids:
                raise ValueError("Invalid station sequence")
            x, y = location(stops[platform], "stop")
            gap, index = min((hypot((lon-x)*108450, (lat-y)*110640), i)
                             for i, (lon, lat) in enumerate(path))
            if gap > 150 or (indices and index <= indices[-1]):
                raise ValueError("Station does not match track geometry")
            indices.append(index)
            ids.append(station)
            stations.setdefault(station, {
                "id": station, "name": stop["stop_name"], "point": point, "lines": [],
            })["lines"].append(key)
        if len(ids) < 2:
            raise ValueError("Incomplete line")
        lines.append({"id": key, "name": route["route_long_name"],
                      "color": "#" + route["route_color"], "stops": ids,
                      "points": path, "indices": indices})

    # Reject a truncated export rather than silently removing known corridors.
    counts = {line["id"]: len(line["stops"]) for line in lines}
    if any(counts.get(key, 0) < n for key, n in MIN_STOPS.items()):
        raise ValueError("Incomplete Bengaluru network")
    for first, second in (("purple", "green"), ("green", "yellow"), ("yellow", "pink")):
        if first in counts and second in counts and not any(
            first in s["lines"] and second in s["lines"] for s in stations.values()
        ):
            raise ValueError("Missing interchange")
    return {
        "version": info["feed_version"], "valid_from": start.isoformat(),
        "valid_until": end.isoformat(), "checked_at": now.isoformat(),
        "sha256": hashlib.sha256(raw).hexdigest(), "source": URL,
        "lines": lines, "stations": list(stations.values()),
    }


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    tmp = Path(f.name)
    try:
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def refresh(root):
    global _busy, _retry_after
    try:
        req = Request(URL, headers={"User-Agent": "UrbanTwin/1.0 Bengaluru metro map"})
        with urlopen(req, timeout=12) as response:
            raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Oversized feed")
        network = parse(raw, datetime.now(IST))
        root.mkdir(parents=True, exist_ok=True)
        original = root / (network["sha256"] + ".zip")
        if not original.exists():
            save(original, raw)
        save(root / "network.json", json.dumps(network).encode())
    except Exception:
        # A failed background fetch must not erase the last good map.
        import logging
        logging.getLogger(__name__).warning("Metro update failed", exc_info=True)
        with LOCK:
            _retry_after = monotonic() + 900
    finally:
        with LOCK:
            _busy = False


def directory():
    return Path(os.environ.get("URBANTWIN_METRO_DIR", archive_dir() / "metro"))


@router.get("/metro")
def network(background: BackgroundTasks, response: Response):
    global _busy
    response.headers["Cache-Control"] = "no-store"
    root = directory()
    now = datetime.now(IST)
    data = None
    stale = True
    try:
        doc = json.loads((root / "network.json").read_bytes())
        age = now - datetime.fromisoformat(doc["checked_at"])
        if doc["lines"] and doc["stations"] and doc["source"] == URL:
            stale = (not timedelta(0) <= age < timedelta(days=1)
                     or not doc["valid_from"] <= now.date().isoformat() <= doc["valid_until"])
            data = doc
    except (OSError, ValueError, KeyError, TypeError):
        pass
    with LOCK:
        if stale and not _busy and monotonic() >= _retry_after:
            _busy = True
            background.add_task(refresh, root)
        return {"network": data, "stale": stale, "updating": _busy}


if __name__ == "__main__":
    refresh(directory())
    if _retry_after:
        raise SystemExit(1)
    print("Bengaluru metro map refreshed.")
