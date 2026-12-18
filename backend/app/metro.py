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
from decimal import Decimal
from functools import lru_cache
from math import hypot
from pathlib import Path
from statistics import median
from time import monotonic
from urllib.request import Request, urlopen

from fastapi import APIRouter, BackgroundTasks, Response, Request as ClientRequest
from app.public_data import file_bytes, public_json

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


def seconds(value):
    # GTFS service hours can extend past midnight, e.g. 24:15:00.
    if not re.fullmatch(r"\d{1,2}:[0-5]\d:[0-5]\d", value):
        raise ValueError("Invalid GTFS time")
    h, m, s = map(int, value.split(":"))
    return h * 3600 + m * 60 + s


def timing(ids, candidates, calls, stops, frequencies):
    """Use full-length trips matching the exact station order in this direction."""
    offsets = []
    departures = defaultdict(set)
    intervals = []
    for trip in candidates:
        key = trip["trip_id"]
        if len(calls[key]) != len(ids):
            continue
        ordered = sorted(calls[key])
        if [stops[p]["parent_station"] or p for _, p, _, _ in ordered] != ids:
            continue
        origin = ordered[0][3]
        times = [(a - origin, d - origin) for _, _, a, d in ordered]
        if any(a > d for a, d in times) or any(
            left[1] >= right[0] for left, right in zip(times, times[1:])
        ):
            raise ValueError("Inconsistent Metro stop times")
        offsets.append(times)
        if key in frequencies:
            intervals.extend(frequencies[key])
        else:
            departures[trip["service_id"]].add(origin)
    if not offsets:
        return None
    for values in departures.values():
        ordered = sorted(values)
        intervals.extend(b - a for a, b in zip(ordered, ordered[1:]))
    return {
        "arrival": [median(t[0] for t in group) for group in zip(*offsets)],
        "departure": [median(t[1] for t in group) for group in zip(*offsets)],
        "interval": median(intervals) if intervals else None,
    }


def fare_matrix(attributes, rules, stops, stations):
    """One through fare per ordered pair, in paise, in network station order."""
    prices = {}
    for row in attributes:
        key = row["fare_id"]
        if (row["agency_id"] != "bmrcl" or row["currency_type"] != "INR"
                or not re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,2})?", row["price"])
                or not key or key in prices):
            raise ValueError("Invalid Metro fare definition")
        prices[key] = int(Decimal(row["price"]) * 100)
        if prices[key] <= 0:
            raise ValueError("Invalid Metro fare amount")

    # The interchange's parent stop has no zone. Its platforms carry the zone ID.
    zones = defaultdict(set)
    for stop in stops.values():
        if stop.get("zone_id"):
            zones[stop["parent_station"] or stop["stop_id"]].add(stop["zone_id"])
    if any(len(zones[s]) != 1 for s in stations):
        raise ValueError("Missing or ambiguous Metro fare zone")
    order = [next(iter(zones[s])) for s in stations]
    pairs = {}
    for rule in rules:
        pair = (rule["origin_id"], rule["destination_id"])
        if (rule["fare_id"] not in prices or pair in pairs
                or rule.get("route_id") or rule.get("contains_id")):
            raise ValueError("Unknown or ambiguous Metro fare rule")
        pairs[pair] = prices[rule["fare_id"]]
    if any((a, b) not in pairs for i, a in enumerate(order)
           for j, b in enumerate(order) if i != j):
        raise ValueError("Incomplete Metro fare coverage")
    return [[None if i == j else pairs[a, b] for j, b in enumerate(order)]
            for i, a in enumerate(order)]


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
                calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"],
                                             seconds(s["arrival_time"]), seconds(s["departure_time"])))
        frequencies = defaultdict(list)
        if "frequencies.txt" in archive.namelist():
            for f in rows("frequencies"):
                interval = int(f["headway_secs"])
                if interval <= 0:
                    raise ValueError("Invalid Metro headway")
                frequencies[f["trip_id"]].append(interval)
        changes = list(rows("transfers")) if "transfers.txt" in archive.namelist() else []
        prices = list(rows("fare_attributes"))
        rules = list(rows("fare_rules"))
        shapes = defaultdict(list)
        for r in rows("shapes"):
            shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]), location(r, "shape_pt")))

    stations, lines, platforms = {}, [], {}
    for key, route in routes.items():
        candidates = [t for t in trips.values() if t["route_id"] == key and calls[t["trip_id"]]]
        trip = max(candidates, key=lambda t: (len(calls[t["trip_id"]]), t["direction_id"] == "0"))
        path = [p for _, p in sorted(shapes[trip["shape_id"]])]
        ids, indices = [], []
        if not re.fullmatch("[0-9A-Fa-f]{6}", route["route_color"]):
            raise ValueError("Invalid line colour")
        for _, platform, _, _ in sorted(calls[trip["trip_id"]]):
            station = stops[platform]["parent_station"] or platform
            platforms[platform] = (station, key)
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
                      "points": path, "indices": indices,
                      "forward": timing(ids, candidates, calls, stops, frequencies),
                      "reverse": timing(ids[::-1], candidates, calls, stops, frequencies)})

    transfers = []
    for change in changes:
        left = platforms.get(change["from_stop_id"])
        right = platforms.get(change["to_stop_id"])
        if change["transfer_type"] != "2" or not left or not right or left[0] != right[0]:
            continue
        duration = int(change["min_transfer_time"])
        if duration < 0:
            raise ValueError("Invalid transfer duration")
        transfers.append({"station": left[0], "from": left[1], "to": right[1], "seconds": duration})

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
        "lines": lines, "stations": list(stations.values()), "transfers": transfers,
        "fare_paise": fare_matrix(prices, rules, stops, stations),
    }


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    tmp = Path(f.name)
    try:
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def refresh(root, previous=None):
    global _busy, _retry_after
    try:
        # Upgrade older cache formats offline without advancing the timestamp.
        if previous and re.fullmatch("[a-f0-9]{64}", previous.get("sha256", "")):
            path = root / (previous["sha256"] + ".zip")
            if path.is_file():
                raw = path.read_bytes()
                if hashlib.sha256(raw).hexdigest() == previous["sha256"]:
                    updated = parse(raw, datetime.fromisoformat(previous["checked_at"]))
                    save(root / "network.json", json.dumps(updated).encode())
                    return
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


@lru_cache(maxsize=2)
def _decode(raw):
    # Only immutable feed content is reusable. Check validity and refresh state per request.
    doc = json.loads(raw)
    body = json.dumps({"network": doc, "stale": False, "updating": False},
                      ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    return doc, body


def _snapshot(root):
    now = datetime.now(IST)
    data = None
    stale = True
    try:
        doc, body = _decode(file_bytes(root / "network.json"))
        age = now - datetime.fromisoformat(doc["checked_at"])
        if doc["lines"] and doc["stations"] and doc["source"] == URL:
            stale = (not timedelta(0) <= age < timedelta(days=1)
                     or not doc["valid_from"] <= now.date().isoformat() <= doc["valid_until"])
            data = doc
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return data, stale, body if data is not None else None


def saved_network(root):
    data, stale, _ = _snapshot(root)
    return data, stale


@router.get("/metro")
def network(background: BackgroundTasks, response: Response, request: ClientRequest):
    global _busy
    response.headers["Cache-Control"] = "no-store"
    root = directory()
    data, stale, body = _snapshot(root)
    with LOCK:
        upgrade = not stale and ("transfers" not in data or "fare_paise" not in data)
        if (stale or upgrade) and not _busy and monotonic() >= _retry_after:
            _busy = True
            background.add_task(refresh, root, data if upgrade else None)
        result = {"network": data, "stale": stale, "updating": _busy}
    if stale or result["updating"]:
        return result
    return public_json(request, body)


if __name__ == "__main__":
    refresh(directory())
    if _retry_after:
        raise SystemExit(1)
    print("Bengaluru metro map refreshed.")
