"""Match individual road segments to mapped vulnerability buffers and nearby model cells."""

import json
from datetime import UTC, datetime
from itertools import pairwise

from fastapi import HTTPException

from app.city_tiles import BOUNDS, archive_dir
from app.import_flood_sites import ITEM

X, Y = 108450, 110640


def distance2(a, b):
    return ((a[0] - b[0]) * X) ** 2 + ((a[1] - b[1]) * Y) ** 2


def flood_sites():
    try:
        data = json.loads((archive_dir() / "flood-sites.json").read_bytes())
        sites = data["sites"]
        if not sites or not isinstance(sites, list) or data["source"] != ITEM:
            return None
        if datetime.fromisoformat(data["retrieved_at"]).tzinfo is None:
            return None
        west, south, east, north = BOUNDS
        for site in sites:
            x, y = site["point"]
            radius = site["radius"]
            if not (
                all(type(v) in (int, float) for v in (x, y, radius))
                and west <= x <= east and south <= y <= north
                and 0 < radius <= 1000
                and isinstance(site["name"], str) and site["name"].strip()
                and site["severity"] in ("Moderate", "Severe")
            ):
                return None
        return data
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def point_vulnerability(point):
    """Check only the selected coordinate, independently of weather availability."""
    layer = flood_sites()
    if not layer:
        raise HTTPException(503, "Flood vulnerability map unavailable.")
    matches = []
    for site in layer["sites"]:
        gap = distance2(point, site["point"]) ** 0.5
        if gap <= site["radius"]:
            matches.append({**site, "gap_m": round(gap)})
    return {
        "source": layer["source"],
        "retrieved_at": layer["retrieved_at"],
        "sites": sorted(matches, key=lambda site: site["gap_m"]),
    }


def nearby(points, sites):
    # Project each site onto the closest point of each segment, including long straight edges.
    edges = []
    metres = 0
    for a, b in pairwise(points):
        dx, dy = (b[0] - a[0]) * X, (b[1] - a[1]) * Y
        length = (dx * dx + dy * dy) ** 0.5
        if length:
            edges.append((a, dx, dy, length, metres))
            metres += length
    hits = []
    xs, ys = zip(*points, strict=True)
    west, east, south, north = min(xs), max(xs), min(ys), max(ys)
    for site in sites:
        x, y = site["point"]
        r = site["radius"]
        if not (
            west - r / X <= x <= east + r / X and south - r / Y <= y <= north + r / Y
        ):
            continue
        best = None
        for a, dx, dy, length, start in edges:
            px, py = (x - a[0]) * X, (y - a[1]) * Y
            if abs(px) > r + abs(dx) or abs(py) > r + abs(dy):
                continue
            t = min(1, max(0, (px * dx + py * dy) / (length * length)))
            gap = ((px - t * dx) ** 2 + (py - t * dy) ** 2) ** 0.5
            if gap <= r and (best is None or gap < best[0]):
                best = (gap, start + t * length)
        if best:
            hits.append(
                {**site, "gap_m": round(best[0]), "at_km": round(best[1] / 1000, 2)}
            )
    return sorted(hits, key=lambda hit: hit["at_km"])


def sample_weather(point, weather, now, hour):
    if not weather or not weather["locations"]:
        return None

    def gap(name):
        lat, lon = weather["locations"][name]["grid"]
        return distance2(point, (lon, lat)) ** 0.5

    name = min(weather["locations"], key=gap)
    if gap(name) > 12000:
        return None
    cell = weather["locations"][name]
    for i in reversed(range(len(cell["times"]))):
        stamp = datetime.fromisoformat(cell["times"][i]).replace(tzinfo=UTC)
        if stamp > now or (
            hour is not None and stamp.astimezone(now.tzinfo).hour != hour
        ):
            continue
        values = cell["values"]
        return {
            "site": name,
            "gap_km": round(gap(name) / 1000, 1),
            "time": stamp.isoformat(),
            "download": weather["id"],
            "rain": values["precipitation"][i] if "precipitation" in values else None,
            "temp": values["temperature_2m"][i] if "temperature_2m" in values else None,
        }
    return None


def enrich(result, trip, query):
    layer = flood_sites()
    result["flood_source"] = layer["source"] if layer else None
    result["flood_retrieved_at"] = layer.get("retrieved_at") if layer else None
    try:
        rows = query("""SELECT id,locations,fetched_at FROM environment.downloads
                      WHERE feed='weather' ORDER BY fetched_at DESC,id DESC LIMIT 1""")
    except HTTPException:
        rows = []
    result["weather_downloaded_at"] = rows[0].get("fetched_at") if rows else None
    now = datetime.fromisoformat(result["time"])
    for route in result["routes"]:
        points = [route["parts"][0]["points"][0]]
        lengths = [0.0]
        for part in route["parts"]:
            for p in part["points"][1:]:
                lengths.append(lengths[-1] + distance2(points[-1], p) ** 0.5)
                points.append(p)
        half = lengths[-1] / 2
        middle = points[0]
        for j, (start, end) in enumerate(pairwise(lengths)):
            if start < half <= end:
                fraction = (half - start) / (end - start)
                middle = [
                    a + (b - a) * fraction
                    for a, b in zip(points[j], points[j + 1], strict=True)
                ]
                break
        route["flood_sites"] = nearby(points, layer["sites"]) if layer else None
        route["weather_points"] = [trip.start, middle, trip.end]
        route["weather"] = [
            sample_weather(point, rows[0] if rows else None, now, trip.hour)
            for point in route["weather_points"]
        ]
    return result
