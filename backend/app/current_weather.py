"""One fresh, unit-checked current conditions sample per Bengaluru point."""

import json
import os
from datetime import UTC, datetime, timedelta
from http.client import HTTPException as TransportError
from math import isfinite
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.city_tiles import BOUNDS
from app.simulation import distance_km

GOOGLE = "https://weather.googleapis.com/v1/currentConditions:lookup"
METEO = "https://api.open-meteo.com/v1/forecast"
FIELDS = {
    "temperature_2m": "°C",
    "relative_humidity_2m": "%",
    "wind_speed_10m": "km/h",
    "wind_direction_10m": "°",
    "precipitation": "mm",
    "precipitation_probability": "%",
}
ERRORS = (
    OSError,
    TransportError,
    KeyError,
    ValueError,
    TypeError,
    OverflowError,
    AttributeError,
)


class Location(BaseModel):
    latitude: float = Field(ge=BOUNDS[1], le=BOUNDS[3])
    longitude: float = Field(ge=BOUNDS[0], le=BOUNDS[2])


def read(url, params, key=None):
    headers = {
        "User-Agent": "UrbanTwin/1.0 Bengaluru locality weather",
        "Accept": "application/json",
    }
    if key:
        headers["X-Goog-Api-Key"] = key
    req = Request(url + "?" + urlencode(params), headers=headers)
    with urlopen(req, timeout=5) as res:
        return json.loads(res.read(100000))


def number(v, lo, hi):
    if type(v) not in (int, float) or not isfinite(v) or not lo <= v <= hi:
        raise ValueError("Invalid weather field")
    return v


def sample(
    provider, stamp, temperature, humidity, speed, chance, amount, direction, now
):
    if stamp.tzinfo is None or not -timedelta(minutes=5) <= now - stamp <= timedelta(
        minutes=30
    ):
        raise ValueError("Stale or future sample")
    return {
        "provider": provider,
        "time": stamp.isoformat(),
        "checked_at": now.isoformat(),
        "temperature": number(temperature, -90, 65),
        "humidity": number(humidity, 0, 100),
        "speed": number(speed, 0, 500),
        "chance": number(chance, 0, 100) if chance is not None else None,
        "amount": number(amount, 0, 2000) if amount is not None else None,
        "direction": number(direction, 0, 360) if direction is not None else None,
    }


def google(point, key, now):
    doc = read(
        GOOGLE,
        {
            "location.latitude": point.latitude,
            "location.longitude": point.longitude,
            "unitsSystem": "METRIC",
        },
        key,
    )
    temp = doc["temperature"]
    wind = doc["wind"]
    speed = wind["speed"]
    rain = doc.get("precipitation", {})
    qpf = rain.get("qpf", {})
    if temp["unit"] != "CELSIUS" or speed["unit"] != "KILOMETERS_PER_HOUR":
        raise ValueError("Wrong units")
    return sample(
        "Google Weather",
        datetime.fromisoformat(doc["currentTime"]),
        temp["degrees"],
        doc["relativeHumidity"],
        speed["value"],
        rain.get("probability", {}).get("percent"),
        qpf.get("quantity") if qpf.get("unit") == "MILLIMETERS" else None,
        wind.get("direction", {}).get("degrees"),
        now,
    )


def meteo(point, now):
    doc = read(
        METEO,
        {
            "latitude": point.latitude,
            "longitude": point.longitude,
            "current": ",".join(FIELDS),
            "hourly": "relative_humidity_2m,precipitation_probability,precipitation",
            "past_hours": 3,
            "forecast_hours": 4,
            "timezone": "GMT",
            "timeformat": "unixtime",
            "temperature_unit": "celsius",
            "wind_speed_unit": "kmh",
            "precipitation_unit": "mm",
        },
    )
    units = doc["current_units"]
    current = doc["current"]
    if (
        units["time"] != "unixtime"
        or units["interval"] != "seconds"
        or doc["utc_offset_seconds"] != 0
    ):
        raise ValueError("Unexpected clock")
    if any(units.get(k) != u for k, u in FIELDS.items() if current.get(k) is not None):
        raise ValueError("Wrong units")
    grid = [number(doc["longitude"], -180, 180), number(doc["latitude"], -90, 90)]
    gap = distance_km((point.longitude, point.latitude), grid)
    if gap > 25:
        raise ValueError("Grid is outside the locality")
    hourly = doc.get("hourly", {})
    hours = hourly.get("time", [])
    previous = int(now.timestamp()) // 3600 * 3600

    def at(field, end):
        if (end not in hours or doc.get("hourly_units", {}).get(field) != FIELDS[field]):
            return None
        values = hourly.get(field, [])
        idx = hours.index(end)
        return values[idx] if idx < len(values) else None

    humidity = current.get("relative_humidity_2m")
    amount = current.get("precipitation")
    chance = at("precipitation_probability", previous + 3600)
    def stamp(seconds):
        return datetime.fromtimestamp(seconds, tz=UTC).isoformat()

    result = sample(
        "Open-Meteo",
        datetime.fromtimestamp(current["time"], tz=UTC),
        current["temperature_2m"],
        humidity if humidity is not None else at("relative_humidity_2m", previous),
        current["wind_speed_10m"],
        chance if chance is not None else current.get("precipitation_probability"),
        amount if amount is not None else at("precipitation", previous),
        current.get("wind_direction_10m"),
        now,
    )
    return {
        **result,
        "grid": grid,
        "grid_km": round(gap, 1),
        "interval_seconds": number(current["interval"], 1, 3600) if amount is not None else 3600,
        "chance_end": stamp(previous+3600) if chance is not None else None,
        "humidity_at": stamp(previous) if humidity is None else None,
        "rain_end": stamp(previous) if amount is None else None,
    }


def current_weather(point):
    key = os.getenv("GOOGLE_WEATHER_API_KEY", "").strip()
    if key:
        try:
            primary = google(point, key, datetime.now(UTC))
            if primary["chance"] is not None and primary["amount"] is not None:
                return primary
            try:
                return {**meteo(point, datetime.now(UTC)), "google_unavailable": True}
            except ERRORS:
                return primary
        except ERRORS:
            pass
    try:
        return {**meteo(point, datetime.now(UTC)), "google_unavailable": bool(key)}
    except ERRORS:
        raise HTTPException(
            503, "A fresh weather sample is unavailable for this location."
        ) from None
