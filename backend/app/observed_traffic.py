"""Bengaluru bus-speed observations for the local planner's Now view."""

import json
from collections import defaultdict
from datetime import UTC, datetime
from http.client import HTTPException as TransportError
from itertools import pairwise
from math import ceil, hypot, isfinite
from threading import Lock
from time import time
from urllib.request import Request, urlopen

from app.city_tiles import BOUNDS
from app.routing import band

URL = "https://api.reclaim.city/traffic/v1/bengaluru/speeds?when=now&min_buses=3&limit=20000"
MAX_AGE = 1200
CELL = 75
GAP = 18
X, Y = 108450, 110640
_lock = Lock()
_cache = {}
INVALID = (KeyError, TypeError, ValueError, IndexError, OverflowError, AttributeError)


def xy(p):
    return (p[0] - BOUNDS[0]) * X, (p[1] - BOUNDS[1]) * Y


def valid(value, lo, hi):
    return type(value) in (int, float) and isfinite(value) and lo <= value <= hi


def road(feature):
    props = feature["properties"]
    geometry = feature["geometry"]
    speed = props["speed_kmph_now"]
    free = props["free_flow_kmph"]
    count = props["buses_last_hour"]
    points = geometry["coordinates"]
    if (
        geometry["type"] != "LineString"
        or not 2 <= len(points) <= 2000
        or props["congestion_basis"] != "now"
        or not valid(speed, 0, 150)
        or not valid(free, 0.1, 150)
        or type(count) is not int
        or count < 3
        or not all(valid(x, 77, 78.3) and valid(y, 12.4, 13.6) for x, y in points)
    ):
        return None
    info = {
        "level": band(1 - speed / free),
        "bus_kmh": speed,
        "baseline_kmh": free,
        "buses": count,
        "from_stop": str(props["from_stop"])[:100],
        "to_stop": str(props["to_stop"])[:100],
    }
    return info, list(map(xy, points))


def build_index(doc, now):
    updated = doc["freshness"]["source_updated"]
    if (
        doc["city"] != "bengaluru"
        or doc["when"] != "now"
        or doc["now_window_min"] != 60
        or doc["freshness"]["ok"] is not True
        or not valid(updated, now - MAX_AGE, now + 120)
        or not isinstance(doc["features"], list)
        or len(doc["features"]) > 20000
    ):
        raise ValueError("Invalid or stale traffic feed")
    cells = defaultdict(list)
    for f in doc["features"]:
        try:
            item = road(f)
        except INVALID:
            continue
        if not item:
            continue
        info, points = item
        for (x, y), (u, v) in pairwise(points):
            length = hypot(u - x, v - y)
            if not 1 <= length <= 1500:
                continue
            edge = (x, y, (u - x) / length, (v - y) / length, length, info)
            # Include the search radius so each route sample needs one lookup.
            for i in range(int((min(x, u) - GAP) // CELL), int((max(x, u) + GAP) // CELL) + 1):
                for j in range(int((min(y, v) - GAP) // CELL), int((max(y, v) + GAP) // CELL) + 1):
                    cells[i, j].append(edge)
    return updated, cells


def snapshot():
    # A single citywide request serves every trip. No user coordinates leave the API.
    with _lock:
        now = time()
        if now < _cache.get("until", 0):
            item = _cache.get("item")
            return item if item and now - item[0] <= MAX_AGE else None
        req = Request(URL, headers={
            "User-Agent": "UrbanTwin/1.0 (+https://github.com/Suri1107/UrbanTwin-AI)",
            "Accept": "application/json",
        })
        try:
            with urlopen(req, timeout=7) as res:
                doc = json.loads(res.read(20_000_000))
            item = build_index(doc, time())
        except (OSError, TransportError, *INVALID):
            _cache.update(item=None, until=time() + 60)
            return None
        _cache.update(item=item, until=min(time() + 240, item[0] + MAX_AGE))
        return item


def nearest(cells, x, y, dx, dy):
    best, choice = (GAP * GAP, 0), None
    for a, b, ux, uy, length, info in cells.get((int(x // CELL), int(y // CELL)), ()):
        # Within 30 degrees of the travel direction, including one-way streets.
        if dx * ux + dy * uy < 0.8660254:
            continue
        px, py = x - a, y - b
        along = min(length, max(0, px * ux + py * uy))
        rank = ((px - along * ux) ** 2 + (py - along * uy) ** 2, -info["buses"])
        if rank < best:
            best, choice = rank, info
    return choice


def samples(parts, cells):
    for part in parts:
        for a, b in pairwise(part["points"]):
            x, y = xy(a)
            u, v = xy(b)
            length = hypot(u - x, v - y)
            if not length:
                continue
            count = ceil(length / 20)
            dx, dy = (u - x) / length, (v - y) / length
            for i in range(count):
                t = (i + 0.5) / count
                match = nearest(cells, x + t * (u - x), y + t * (v - y), dx, dy)
                end = b if i + 1 == count else [
                    a[k] + (b[k] - a[k]) * (i + 1) / count for k in (0, 1)
                ]
                yield match, length / count, end


def match_route(route, cells):
    original = route["parts"]
    points = [original[0]["points"][0]]
    spans = []
    for match, metres, end in samples(original, cells):
        if not spans or spans[-1]["match"] is not match:
            spans.append({"match": match, "metres": 0, "points": [points[-1]]})
        points = spans[-1]["points"]
        points.append(end)
        spans[-1]["metres"] += metres
    if not spans:
        return
    scale = sum(p["metres"] for p in original) / sum(p["metres"] for p in spans)
    covered = 0
    parts = []
    for span in spans:
        # Reject brief touches at crossings and tilted parallel roads.
        info = span["match"] if span["metres"] >= 35 else None
        metres = span["metres"] * scale
        if info:
            covered += metres
        elif parts and parts[-1]["level"] == "Route":
            parts[-1]["metres"] += metres
            parts[-1]["points"].extend(span["points"][1:])
            continue
        parts.append({**(info or {"level": "Route"}), "metres": metres, "points": span["points"]})
    route["parts"] = parts
    route["covered_m"] = round(covered)
    route["estimated_level"] = route.pop("level")


def observe(result):
    item = snapshot()
    result["bus_feed"] = {
        "updated": datetime.fromtimestamp(item[0], UTC).isoformat() if item else None,
        "checked": datetime.now(UTC).isoformat(),
        "window_minutes": 60,
    }
    for route in result["routes"]:
        match_route(route, item[1] if item else {})
    return result
