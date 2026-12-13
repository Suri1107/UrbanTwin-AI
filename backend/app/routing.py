"""Distance and travel-time routing over the installed Bengaluru street graph."""

import json
import os
from array import array
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from heapq import heappop, heappush
from http.client import HTTPException as TransportError
from math import hypot, inf
from threading import Lock
from typing import Annotated
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.city_tiles import BOUNDS, archive_dir, source
from app.traffic_seed import SOURCE

IST = timezone(timedelta(hours=5, minutes=30))
Point = tuple[
    Annotated[float, Field(ge=BOUNDS[0], le=BOUNDS[2])],
    Annotated[float, Field(ge=BOUNDS[1], le=BOUNDS[3])],
]


class Trip(BaseModel):
    start: Point
    end: Point
    wider_search: bool = False
    hour: int | None = Field(default=None, ge=0, le=23)


def sector(x, y):
    dx, dy = x - 77.594, y - 12.977
    if abs(dx) > abs(dy):
        return "East" if dx > 0 else "West"
    return "North" if dy > 0 else "South"


class Streets:
    def __init__(self, file):
        def block(n):
            values = array("I")
            values.fromfile(file, n)
            return values

        self.n, count = block(2)
        coords = block(self.n * 2)
        self.points = [(x / 1e6, y / 1e6) for x, y in zip(coords[::2], coords[1::2])]
        self.graphs = [(block(self.n + 1), block(3 * count)) for _ in range(2)]
        self.cells = defaultdict(list)
        self.sectors = []
        for i, (x, y) in enumerate(self.points):
            self.cells[int(x * 100), int(y * 100)].append(i)
            self.sectors.append(sector(x, y))

        # Cache edge sequences only. A replacement graph gets empty caches.
        self.shortest = lru_cache(maxsize=32)(self.path)
        self.study_paths = lru_cache(maxsize=16)(self._study_paths)

    def _study_paths(self, start, end, sector_speeds):
        factors = dict(sector_speeds)
        paths = [self.shortest(start, end)]
        for penalty in (False, True):
            avoid = (
                {(a, b) for path in paths for a, b, _, _ in path} if penalty else set()
            )
            candidate = self.path(start, end, factors, avoid)
            length = sum(edge[2] for edge in candidate)
            if all(
                sum(e[2] for e in candidate if e in set_path) < 0.95 * length
                for set_path in map(set, paths)
            ):
                paths.append(candidate)
        return tuple(paths)

    def snap(self, point, wider_search=False):
        x, y = point
        limit = 3000 if wider_search else 800
        cells = 3 if wider_search else 1
        candidates = (
            v
            for a in range(int(x * 100) - cells, int(x * 100) + cells + 1)
            for b in range(int(y * 100) - cells, int(y * 100) + cells + 1)
            for v in self.cells.get((a, b), ())
        )
        distance, vertex = min(
            (
                (
                    hypot(
                        (self.points[v][0] - x) * 108450,
                        (self.points[v][1] - y) * 110640,
                    ),
                    v,
                )
                for v in candidates
            ),
            default=(inf, None),
        )
        if distance > limit:
            raise HTTPException(
                422,
                f"No connected street within {limit} m. Pick a point closer to a main road.",
                headers={
                    "X-UrbanTwin-Wider-Search": "no" if wider_search else "available"
                },
            )
        return vertex, round(distance)

    def path(self, start, end, factors=None, avoid=frozenset()):
        # Bidirectional Dijkstra. Reverse search prices the original directed arc.
        costs = [[inf] * self.n for _ in range(2)]
        parents = [{}, {}]
        queues = [[(0, start)], [(0, end)]]
        costs[0][start] = costs[1][end] = 0
        best, meet = inf, None
        while queues[0] and queues[1]:
            if queues[0][0][0] + queues[1][0][0] >= best:
                break
            side = int(queues[1][0][0] < queues[0][0][0])
            cost, v = heappop(queues[side])
            if cost > costs[side][v]:
                continue
            offsets, edges = self.graphs[side]
            for j in range(3 * offsets[v], 3 * offsets[v + 1], 3):
                w, length, speed = edges[j], edges[j + 1], edges[j + 2]
                a, b = (w, v) if side else (v, w)
                weight = (
                    length
                    if factors is None
                    else length / (speed * factors[self.sectors[a]])
                )
                alt = cost + weight * (2.5 if (a, b) in avoid else 1)
                if alt >= costs[side][w]:
                    continue
                costs[side][w] = alt
                parents[side][w] = (v, length, speed)
                heappush(queues[side], (alt, w))
                if alt + costs[1 - side][w] < best:
                    best, meet = alt + costs[1 - side][w], w
        if meet is None:
            raise HTTPException(422, "No connected route between these points.")
        path = []
        node = meet
        while node != start:
            prev, length, speed = parents[0][node]
            path.append((prev, node, length, speed))
            node = prev
        path.reverse()
        node = meet
        while node != end:
            nxt, length, speed = parents[1][node]
            path.append((node, nxt, length, speed))
            node = nxt
        return tuple(path)

    def describe(self, path, factors, name):
        distance = free = duration = 0
        parts = []
        for a, b, length, speed in path:
            factor = factors[self.sectors[a]]
            distance += length
            free += length * 0.36 / speed
            duration += length * 0.36 / speed / factor
            level = band(1 - factor)
            if not parts or parts[-1]["level"] != level:
                parts.append({"level": level, "points": [self.points[a]]})
            parts[-1]["points"].append(self.points[b])
        return summary(name, distance / 10, duration, free, parts)


def band(loss):
    return "Heavy" if loss >= 0.4 else "Moderate" if loss >= 0.2 else "Light"


def summary(name, metres, seconds, free, parts):
    return {
        "name": name,
        "km": round(metres / 1000, 2),
        "minutes": max(1, round(seconds / 60)),
        "delay": round(max(0, seconds - free) / 60, 1),
        "level": band(1 - free / seconds),
        "parts": parts,
    }


# Serialize cold loads so concurrent first requests share one city graph.
_load_lock = Lock()


@lru_cache(maxsize=1)
def graph(path, modified_ns=None):
    with path.open("rb") as file:
        return Streets(file)


def live_routes(trip, key):
    coords = ":".join(f"{lat:.6f},{lon:.6f}" for lon, lat in (trip.start, trip.end))
    params = urlencode(
        {
            "key": key,
            "traffic": "true",
            "maxAlternatives": 2,
            "routeType": "fastest",
            "computeTravelTimeFor": "all",
            "sectionType": "traffic",
            "travelMode": "car",
        }
    )
    with urlopen(
        f"https://api.tomtom.com/routing/1/calculateRoute/{coords}/json?{params}",
        timeout=6,
    ) as response:
        routes = json.loads(response.read(4000000))["routes"]
    results = []
    for route in routes:
        data = route["summary"]
        points = [[p["longitude"], p["latitude"]] for p in route["legs"][0]["points"]]
        seconds = data["liveTrafficIncidentsTravelTimeInSeconds"]
        free = data["noTrafficTravelTimeInSeconds"]
        if min(seconds, free) <= 0 or len(points) < 2:
            continue
        parts = []
        cursor = 0
        for s in sorted(
            route.get("sections", []), key=lambda section: section["startPointIndex"]
        ):
            if s["sectionType"] != "TRAFFIC":
                continue
            a, b = s["startPointIndex"], s["endPointIndex"]
            a = max(a, cursor)
            if not 0 <= a < b < len(points):
                continue
            if cursor < a:
                parts.append({"level": "Route", "points": points[cursor : a + 1]})
            parts.append({"level": "Delay", "points": points[a : b + 1]})
            cursor = max(cursor, b)
        if cursor < len(points) - 1:
            parts.append({"level": "Route", "points": points[cursor:]})
        results.append(
            summary(
                "Fastest" if not results else f"Alternative {len(results)}",
                data["lengthInMeters"],
                seconds,
                free,
                parts,
            )
        )
    return results


def plan(trip, query):
    now = datetime.now(IST)
    hour = now.hour if trip.hour is None else trip.hour
    if (
        hypot(
            (trip.start[0] - trip.end[0]) * 108450,
            (trip.start[1] - trip.end[1]) * 110640,
        )
        < 40
    ):
        raise HTTPException(422, "Choose two different locations at least 40 m apart.")
    key = os.getenv("TOMTOM_API_KEY")
    live = []
    if key and trip.hour is None:
        try:
            live = live_routes(trip, key)
        except (OSError, TransportError, KeyError, TypeError, IndexError, ValueError):
            pass
    revision = source().get("revision", "")
    file = archive_dir() / (revision + ".roads")
    result = {
        "routes": live,
        "time": now.isoformat(),
        "hour": hour,
        "live": bool(live),
        "provider_configured": bool(key),
        "revision": revision,
        "snap": None,
    }
    if not file.is_file():
        if live:
            return result
        raise HTTPException(
            503,
            "Build the road index for the local Bengaluru map to enable route planning.",
        )
    with _load_lock:
        streets = graph(file, file.stat().st_mtime_ns)
    try:
        a, da = streets.snap(trip.start, trip.wider_search)
        b, db = streets.snap(trip.end, trip.wider_search)
        if a == b:
            raise HTTPException(
                422,
                "Both points match the same street vertex. Move one pin farther away.",
            )
        if live:
            shortest = streets.shortest(a, b)
    except HTTPException:
        if live:
            return result
        raise
    result["snap"] = [da, db]
    if live:
        result["shortest_km"] = round(sum(e[2] for e in shortest) / 10000, 2)
        return result
    rows = query(
        """SELECT n.sector,avg(h.congestion) AS loss FROM traffic.hours h
           JOIN traffic.network n ON h.road_id=n.id AND h.scenario=n.scenario
           WHERE h.hour=:hour AND h.scenario=:source GROUP BY n.sector""",
        {"hour": hour, "source": SOURCE},
    )
    factors = {row["sector"]: max(0.1, 1 - float(row["loss"]) / 100) for row in rows}
    if len(factors) != 4:
        raise HTTPException(503, "The hourly traffic study is unavailable.")
    paths = streets.study_paths(a, b, tuple(sorted(factors.items())))
    result["routes"] = [
        streets.describe(path, factors, "Shortest" if not i else f"Alternative {i}")
        for i, path in enumerate(paths)
    ]
    return result
