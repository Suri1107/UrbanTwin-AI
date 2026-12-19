"""Distance and travel-time routing over the installed Bengaluru street graph."""

import json
import os
from array import array
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from heapq import heappop, heappush
from http.client import HTTPException as TransportError
from math import hypot, inf, ceil, degrees, atan2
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


# Synthetic running-delay multipliers by free-flow speed in the street index.
# Junction waits are priced separately, on arrival at the directed edge's end.
RUNNING = {75: 0.18, 55: 0.29, 45: 0.38, 38: 0.50, 32: 0.56, 25: 0.48, 15: 0.55}


def junction_waits(graphs, n):
    waits = bytearray(n)
    (outgoing, out), (incoming, inc) = graphs
    for v in range(n):
        i, j = outgoing[v], outgoing[v + 1]
        k, m = incoming[v], incoming[v + 1]
        if j - i + m - k < 3:
            continue
        # Count distinct connecting streets once, including one-way approaches.
        arms = dict(zip(out[3*i:3*j:3], out[3*i+2:3*j:3], strict=True))
        arms.update(zip(inc[3*k:3*m:3], inc[3*k+2:3*m:3], strict=True))
        if len(arms) < 3:
            continue
        major = sum(speed >= 32 for speed in arms.values())
        if major >= 3:
            waits[v] = 18 if max(arms.values()) >= 38 else 10
        elif len(arms) >= 4:
            waits[v] = 5 if major else 3
        else:
            waits[v] = 1
    return waits


def profile(factors, speeds):
    result = {}
    for sector_name, factor in factors.items():
        pressure = 1 / factor - 1
        # The seed's running delay grows with the fourth power of demand.
        load = min(1.0, (pressure / 0.55) ** 0.25)
        result[sector_name] = {
            speed: (0.36 / speed * (1 + RUNNING.get(speed, 1) * pressure), load)
            for speed in speeds
        }
    return result


class Coordinates:
    """Keep millionths of a degree packed until a route needs the points."""

    def __init__(self, values):
        self.values = values

    def __len__(self):
        return len(self.values) // 2

    def __getitem__(self, i):
        return self.values[2*i] / 1e6, self.values[2*i+1] / 1e6


class Streets:
    def __init__(self, file):
        def block(n):
            values = array("I")
            values.fromfile(file, n)
            return values

        self.n, count = block(2)
        coords = block(self.n * 2)
        self.points = Coordinates(coords)
        self.graphs = [(block(self.n + 1), block(3 * count)) for _ in range(2)]
        self.waits = junction_waits(self.graphs, self.n)
        self.speeds = set(self.graphs[0][1][2::3])
        self.cells = defaultdict(lambda: array("I"))
        self.sectors = []
        for i, (x, y) in enumerate(self.points):
            self.cells[int(x * 100), int(y * 100)].append(i)
            self.sectors.append(sector(x, y))

        # Cache edge sequences only. A replacement graph gets empty caches.
        self.shortest = lru_cache(maxsize=32)(self.path)
        self.study_paths = lru_cache(maxsize=16)(self._study_paths)

    def _study_paths(self, start, end, sector_speeds):
        factors = profile(dict(sector_speeds), self.speeds)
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
        costs = [array("d", [inf]) * self.n for _ in range(2)]
        # Parent vertex and edge index instead of a Python tuple per visited node.
        parents = [array("I", [0]) * (2 * self.n) for _ in range(2)]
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
                if factors is None:
                    weight = length
                else:
                    rate, load = factors[self.sectors[a]][speed]
                    weight = length * rate + self.waits[b] * load
                alt = cost + weight * (2.5 if (a, b) in avoid else 1)
                if alt >= costs[side][w]:
                    continue
                costs[side][w] = alt
                parents[side][2*w] = v
                parents[side][2*w+1] = j
                heappush(queues[side], (alt, w))
                if alt + costs[1 - side][w] < best:
                    best, meet = alt + costs[1 - side][w], w
        if meet is None:
            raise HTTPException(422, "No connected route between these points.")
        path = []
        node = meet
        while node != start:
            prev, j = parents[0][2*node:2*node+2]
            length, speed = self.graphs[0][1][j+1:j+3]
            path.append((prev, node, length, speed))
            node = prev
        path.reverse()
        node = meet
        while node != end:
            nxt, j = parents[1][2*node:2*node+2]
            length, speed = self.graphs[1][1][j+1:j+3]
            path.append((node, nxt, length, speed))
            node = nxt
        return tuple(path)

    def describe(self, path, factors, name):
        distance = free = duration = 0.0
        costs = profile(factors, self.speeds)
        parts = []
        # Classify travel time over street stretches, not individual tile vertices.
        total = sum(edge[2] for edge in path)
        section_free = section_time = start = 0.0
        points = [self.points[path[0][0]]]
        for a, b, length, speed in path:
            rate, load = costs[self.sectors[a]][speed]
            distance += length
            section_free += length * 0.36 / speed
            section_time += length * rate + self.waits[b] * load
            points.append(self.points[b])
            if distance < total and (distance - start < 2000 or total - distance < 800):
                continue
            free += section_free
            duration += section_time
            level = band(1 - section_free / section_time)
            if not parts or parts[-1]["level"] != level:
                parts.append(dict(level=level, points=[points[0]], metres=0, seconds=0, free=0))
            part = parts[-1]
            part["points"].extend(points[1:])
            part["metres"] += (distance - start) / 10
            part["seconds"] += section_time
            part["free"] += section_free
            points = [points[-1]]
            start = distance
            section_free = section_time = 0.0
        for part in parts:
            seconds = part.pop("seconds")
            part["speed"] = round(3.6 * part["metres"] / seconds, 1)
            part["delay_s"] = round(seconds - part.pop("free"))
        return summary(name, distance / 10, duration, free, parts)


def band(loss):
    loss = round(loss, 9)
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


@lru_cache(maxsize=2)
def graph(path, modified_ns=None):
    with path.open("rb") as file:
        return Streets(file)


def manoeuvres(points, edges):
    steps = []
    previous = None
    for (a, b, length, _) , (x,y), (lon,lat) in zip(edges, points, points[1:]):
        bearing = degrees(atan2((lon-x)*108450,(lat-y)*110640)) % 360
        delta = 0 if previous is None else (bearing-previous+180)%360-180
        if previous is None or abs(delta) >= 35:
            direction = ["north","northeast","east","southeast","south","southwest","west","northwest"][int((bearing+22.5)/45)%8]
            turn = "Head" if previous is None else (
                "Make a U-turn toward" if abs(delta)>150 else
                "Turn right toward" if delta>0 else "Turn left toward"
            )
            steps.append({"instruction":turn+" "+direction,"point":[x,y],"metres":0})
        steps[-1]["metres"] += length/10
        previous = bearing
    return steps


def station_routes(trip):
    revision = source().get("revision","")
    result = {}
    for mode, suffix in (("walking",".walk"), ("vehicle",".roads")):
        file = archive_dir() / (revision + suffix)
        result[mode] = None
        if not file.is_file():
            continue
        with _load_lock:
            streets = graph(file, file.stat().st_mtime_ns)
        try:
            a, start_gap = streets.snap(trip.start)
            b, end_gap = streets.snap(trip.end)
            if a == b:
                continue
            edges = streets.shortest(a,b)
        except HTTPException:
            continue
        points = [streets.points[a]] + [streets.points[e[1]] for e in edges]
        metres = sum(e[2] for e in edges)/10
        seconds = metres/1.25 if mode == "walking" else sum(
            length*0.36/min(speed,25) + streets.waits[v] for _,v,length,speed in edges
        )
        result[mode] = dict(points=points,metres=round(metres),minutes=ceil(seconds/60),
                            steps=manoeuvres(points,edges),gaps=[start_gap,end_gap])
    return result


def traffic_sections(points, sections, metres):
    # Split overlaps at provider boundaries. Never infer clear roads from gaps.
    levels = {1: "Minor", 2: "Moderate", 3: "Heavy", 4: "Indefinite"}
    spans = []
    cuts = {0, len(points) - 1}
    for section in sections:
        if section.get("sectionType") != "TRAFFIC":
            continue
        a, b = section["startPointIndex"], section["endPointIndex"]
        if not 0 <= a < b < len(points):
            continue
        magnitude = section.get("magnitudeOfDelay")
        spans.append((a, b, magnitude if magnitude in levels else 0))
        cuts.update((a, b))
    parts = []
    total = 0
    boundaries = sorted(cuts)
    for a, b in zip(boundaries, boundaries[1:]):
        rank = max((m for start, end, m in spans if start <= a < end), default=-1)
        level = "Route" if rank < 0 else levels.get(rank, "Delay")
        length = sum(
            hypot((points[i+1][0] - points[i][0]) * 108450,
                  (points[i+1][1] - points[i][1]) * 110640)
            for i in range(a, b)
        )
        if not length:
            continue
        total += length
        if not parts or parts[-1]["level"] != level:
            parts.append(dict(level=level, points=[points[a]], metres=0))
        parts[-1]["points"].extend(points[a+1:b+1])
        parts[-1]["metres"] += length
    for part in parts:
        part["metres"] *= metres / total
    return parts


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
        parts = traffic_sections(points, route.get("sections", []), data["lengthInMeters"])
        if not parts:
            continue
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
