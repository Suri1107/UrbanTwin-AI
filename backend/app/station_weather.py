"""Compare city weather with the nearest recent Bengaluru airport observation."""

import json
import math
from datetime import UTC, datetime
from threading import Lock
from time import monotonic
from urllib.request import Request, urlopen

from fastapi import APIRouter, Query

from app.city_tiles import BOUNDS
from app.simulation import distance_km

router = APIRouter(prefix="/api/v1/environment", tags=["environment"])
URL = "https://aviationweather.gov/api/data/metar?ids=VOBG,VOBL&format=json&hours=3"
_lock = Lock()
_cache_until = 0.0
_reports = []


def reports():
    global _cache_until, _reports
    with _lock:
        if monotonic() >= _cache_until:
            try:
                request = Request(
                    URL, headers={"User-Agent": "UrbanTwin/1.0 Bengaluru weather study"}
                )
                with urlopen(request, timeout=5) as response:
                    data = json.loads(response.read(250_000) or b"[]")
                if not isinstance(data, list):
                    raise ValueError("Expected station reports")
                _reports = data
                _cache_until = monotonic() + 300
            except (OSError, ValueError):
                _cache_until = monotonic() + 60
        return _reports


def closest(rows, latitude, longitude, now):
    candidates = []
    for r in rows:
        if not isinstance(r, dict) or r.get("icaoId") not in ("VOBG", "VOBL"):
            continue
        if not all(
            type(r.get(k)) in (float, int) and math.isfinite(r[k])
            for k in ("temp", "obsTime", "lat", "lon")
        ):
            continue
        if not (
            0 <= now.timestamp() - r["obsTime"] <= 5400
            and -80 <= r["temp"] <= 65
            and BOUNDS[0] <= r["lon"] <= BOUNDS[2]
            and BOUNDS[1] <= r["lat"] <= BOUNDS[3]
        ):
            continue
        km = distance_km((longitude, latitude), (r["lon"], r["lat"]))
        candidates.append((km, -r["obsTime"], r))
    if not candidates:
        return None
    km, _, row = min(candidates, key=lambda x: x[:2])
    knots = row.get("wspd")
    wind = round(knots * 1.852, 1) if type(knots) in (int, float) and 0 <= knots <= 250 else None
    return {
        "station": row["icaoId"],
        "distance_km": round(km, 1),
        "observed_at": datetime.fromtimestamp(row["obsTime"], UTC).isoformat(),
        "temperature_c": row["temp"],
        "wind_kmh": wind,
    }


@router.get("/station")
def station(
    latitude: float = Query(ge=BOUNDS[1], le=BOUNDS[3]),
    longitude: float = Query(ge=BOUNDS[0], le=BOUNDS[2]),
):
    rows = reports()
    return {
        "observation": closest(rows, latitude, longitude, datetime.now(UTC)),
        "source": URL,
    }
