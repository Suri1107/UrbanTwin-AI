"""Open-Meteo daily hourly responses, preserved exactly as received."""

import hashlib
import json
import math
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class Feed:
    source_id: str
    key: str
    endpoint: str
    table: str
    column: str


FEEDS = {
    "weather": Feed(
        "open-meteo-weather",
        "temperature_2m",
        "https://api.open-meteo.com/v1/forecast",
        "weather_observations",
        "temperature_c",
    ),
    "air": Feed(
        "cams-air",
        "pm2_5",
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        "air_observations",
        "pm25_ug_m3",
    ),
}
LAT, LON = 12.975, 77.585
SAMPLES = Path(__file__).with_name("samples")


@dataclass(frozen=True)
class Download:
    body: bytes
    url: str
    fetched_at: datetime
    day: date

    @property
    def digest(self):
        return hashlib.sha256(self.body).hexdigest()


def request_url(feed: Feed, day: date) -> str:
    return (
        f"{feed.endpoint}?latitude={LAT}&longitude={LON}&hourly={feed.key}"
        f"&timezone=GMT&start_date={day}&end_date={day}"
    )


def sample(name: str) -> Download:
    meta = json.loads((SAMPLES / f"{name}.metadata.json").read_bytes())
    day = date.fromisoformat(parse_qs(urlsplit(meta["url"]).query)["start_date"][0])
    download = Download(
        (SAMPLES / f"{name}.json").read_bytes(),
        meta["url"],
        datetime.fromisoformat(meta["fetched_at"]),
        day,
    )
    if download.digest != meta["sha256"] or download.url != request_url(FEEDS[name], day):
        raise ValueError("The archived sample failed its source/checksum check")
    return download


def fetch(feed: Feed, day: date) -> Download:
    url = request_url(feed, day)
    request = Request(
        url, headers={"User-Agent": "UrbanTwin-AI/0.3 (educational Bengaluru workspace)"}
    )
    with urlopen(request, timeout=25) as response:
        body = response.read()
    return Download(body, url, datetime.now(UTC), day)


def records(feed: Feed, download: Download):
    """Yield each original row position, normalized time/value, or its quarantine reason."""
    if download.url != request_url(feed, download.day):
        raise ValueError("Download source or request parameters do not match the registered feed")
    payload = json.loads(download.body)
    if not isinstance(payload, dict):
        raise TypeError("Expected one provider grid cell")
    for key, target in (("latitude", LAT), ("longitude", LON)):
        coord = payload.get(key)
        if type(coord) not in (int, float) or not math.isfinite(coord) or abs(coord - target) > 1:
            raise ValueError(f"Invalid or unexpected grid {key}")
    if payload.get("utc_offset_seconds") != 0 or payload.get("timezone") not in ("GMT", "UTC"):
        raise ValueError("Expected a UTC response")
    units = payload.get("hourly_units")
    if not isinstance(units, dict) or units.get("time") != "iso8601":
        raise ValueError("Expected ISO 8601 hourly timestamps")
    unit = units.get(feed.key)
    allowed = ("°C", "°F") if feed.key == "temperature_2m" else ("μg/m³", "µg/m³", "mg/m³")
    if unit not in allowed:
        raise ValueError(f"Unsupported {feed.key} unit")
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict):
        raise TypeError("Missing hourly fields")
    times, values = hourly.get("time"), hourly.get(feed.key)
    if (
        not isinstance(times, list)
        or not isinstance(values, list)
        or len(times) != len(values)
        or not times
    ):
        raise ValueError("Expected non-empty aligned time and value arrays")
    for index, (stamp, value) in enumerate(zip(times, values, strict=True)):
        try:
            if not isinstance(stamp, str) or "T" not in stamp:
                raise ValueError
            moment = datetime.fromisoformat(stamp)
            moment = (moment if moment.tzinfo else moment.replace(tzinfo=UTC)).astimezone(UTC)
            if moment.date() != download.day or any(
                (moment.minute, moment.second, moment.microsecond)
            ):
                raise ValueError
        except (ValueError, OverflowError):
            yield index, None, None, "invalid_hour"
            continue
        if value is None:
            yield index, moment, None, "missing_value"
            continue
        if type(value) not in (int, float) or not math.isfinite(value):
            yield index, moment, None, "invalid_number"
            continue
        if unit == "°F":
            value = (value - 32) * 5 / 9
        elif unit == "mg/m³":
            value *= 1000
        limits = (-90, 65) if feed.key == "temperature_2m" else (0, 10000)
        if not limits[0] <= value <= limits[1]:
            yield index, moment, None, "outside_range"
        else:
            yield index, moment, value, None
