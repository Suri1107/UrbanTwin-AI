"""Acquire or replay Bengaluru model fields independently of web requests."""

import argparse
import hashlib
import json
import math
import os
import time
from datetime import UTC, datetime, timedelta
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from psycopg import sql
from sqlalchemy import text

from app.database import database_engine
from app.pipeline.provider import FEEDS, LAT, LON, sample

SITES = {
    "City centre": (LAT, LON),
    "Whitefield": (12.970, 77.749),
    "Yelahanka": (13.100, 77.596),
    "Electronic City": (12.844, 77.664),
    "Kengeri": (12.913, 77.484),
}
FIELDS = {
    "weather": {
        "temperature_2m": ("Temperature", "°C", -100, 70),
        "relative_humidity_2m": ("Humidity", "%", 0, 100),
        "precipitation_probability": ("Precipitation chance", "%", 0, 100),
        "precipitation": ("Hourly precipitation", "mm", 0, None),
        "wind_speed_10m": ("Wind speed", "km/h", 0, None),
        "wind_direction_10m": ("Wind direction", "°", 0, 360),
    },
    "air": {
        "us_aqi": ("US AQI", "USAQI", 0, None),
        "pm2_5": ("PM2.5", "μg/m³", 0, None),
        "pm10": ("PM10", "μg/m³", 0, None),
        "carbon_monoxide": ("Carbon monoxide", "μg/m³", 0, None),
        "nitrogen_dioxide": ("Nitrogen dioxide", "μg/m³", 0, None),
        "ozone": ("Ozone", "μg/m³", 0, None),
    },
}


def url_for(feed):
    return (
        FEEDS[feed].endpoint
        + "?"
        + urlencode(
            {
                "latitude": ",".join(str(p[0]) for p in SITES.values()),
                "longitude": ",".join(str(p[1]) for p in SITES.values()),
                "hourly": ",".join(FIELDS[feed]),
                "past_days": 2,
                "forecast_days": 3,
                "timezone": "GMT",
            }
        )
    )


def normalize(body, feed, archived=False):
    payload = json.loads(body)
    sites = list(SITES) if not archived else ["City centre"]
    documents = [payload] if archived else payload
    if not isinstance(documents, list) or len(documents) != len(sites):
        raise ValueError("Unexpected number of grid cells")
    fields = [FEEDS[feed].key] if archived else list(FIELDS[feed])
    locations = {}
    for index, (name, doc) in enumerate(zip(sites, documents, strict=True)):
        if (
            doc.get("location_id", 0) != index
            or doc.get("timezone") not in ("GMT", "UTC")
            or doc.get("utc_offset_seconds") != 0
        ):
            raise ValueError("Unexpected location or time zone")
        grid = [doc["latitude"], doc["longitude"]]
        if any(
            type(v) not in (int, float) or not math.isfinite(v) or abs(v - target) > 0.6
            for v, target in zip(grid, SITES[name])
        ):
            raise ValueError("Unexpected provider grid")
        data = doc["hourly"]
        units = doc["hourly_units"]
        times = data["time"]
        if (
            units.get("time") != "iso8601"
            or not isinstance(times, list)
            or not 1 <= len(times) <= 240
        ):
            raise ValueError("Unexpected hourly series")
        start = datetime.strptime(times[0], "%Y-%m-%dT%H:%M")
        if start.minute or any(
            t != (start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M")
            for i, t in enumerate(times)
        ):
            raise ValueError("Invalid hourly sequence")
        values = {}
        for key in fields:
            if key == "precipitation_probability" and key not in data:
                continue
            _, unit, low, high = FIELDS[feed][key]
            if (
                units.get(key, "").replace("µ", "μ") != unit
                or not isinstance(data[key], list)
                or len(data[key]) != len(times)
            ):
                raise ValueError(f"Invalid units or coverage for {key}")
            for v in data[key]:
                if v is not None and (
                    type(v) not in (int, float)
                    or not math.isfinite(v)
                    or v < low
                    or (high is not None and v > high)
                ):
                    raise ValueError(f"Invalid model value for {key}")
            values[key] = data[key]
        if not any(v is not None for column in values.values() for v in column):
            raise ValueError("Empty model fields")
        locations[name] = {"grid": grid, "times": times, "values": values}
    return locations


def save(db, feed, stamp, url, body, locations):
    db.execute(
        text("""INSERT INTO environment.downloads(feed,source_id,fetched_at,url,sha256,body,locations)
        VALUES(:feed,:src,:at,:url,:sha,:body,CAST(:locations AS jsonb)) ON CONFLICT DO NOTHING"""),
        {
            "feed": feed,
            "src": FEEDS[feed].source_id,
            "at": stamp,
            "url": url,
            "sha": hashlib.sha256(body).hexdigest(),
            "body": body,
            "locations": json.dumps(locations, allow_nan=False),
        },
    )


def seed_archive(db):
    for feed in FEEDS:
        download = sample(feed)
        save(
            db,
            feed,
            download.fetched_at,
            download.url,
            download.body,
            normalize(download.body, feed, archived=True),
        )


def acquire(url):
    request = Request(
        url, headers={"User-Agent": "UrbanTwinAI/0.8 (educational Bengaluru dashboard)"}
    )
    for attempt in range(3):
        try:
            with urlopen(request, timeout=18) as response:
                body = response.read(1_000_001)
            if len(body) > 1_000_000:
                raise ValueError("Oversized model response")
            return body
        except (OSError, HTTPException) as e:
            if attempt == 2 or (
                isinstance(e, HTTPError) and e.code < 500 and e.code != 429
            ):
                raise
            time.sleep(2**attempt)


def refresh(engine, force=False, fetch=acquire):
    results = {}
    for index, feed in enumerate(FEEDS):
        with engine.begin() as db:
            # Only one acquisition per feed at a time, across workers and manual runs.
            db.execute(
                text("SELECT pg_advisory_xact_lock(814138,:key)"), {"key": index}
            )
            # The queue records requests on the database clock. Use that same
            # clock after acquiring the lock, even when the worker clock lags.
            stamp = db.scalar(text("SELECT clock_timestamp()")).astimezone(UTC)
            state = db.execute(
                text("SELECT attempted_at,ok,requested_at FROM environment.refresh WHERE feed=:f"),
                {"f": feed},
            ).first()
            if (
                state
                and not force
                and state.requested_at is None
                and stamp - state.attempted_at
                < timedelta(minutes=60 if state.ok else 5)
            ):
                results[feed] = "cached" if state.ok else "fallback"
                continue
            url = url_for(feed)
            try:
                body = fetch(url)
                rows = normalize(body, feed)
            except (
                OSError,
                HTTPException,
                ValueError,
                KeyError,
                TypeError,
                AttributeError,
            ) as exc:
                results[feed] = "fallback"
                print(f"{feed}: retaining the previous download ({type(exc).__name__})")
            else:
                save(db, feed, stamp, url, body, rows)
                results[feed] = "updated"
            db.execute(
                text("""INSERT INTO environment.refresh(feed,attempted_at,ok) VALUES(:f,:at,:ok) ON CONFLICT(feed)
                DO UPDATE SET attempted_at=excluded.attempted_at,ok=excluded.ok,
                  requested_at=CASE WHEN environment.refresh.requested_at IS DISTINCT FROM :handled
                                    THEN environment.refresh.requested_at END"""),
                {"f": feed, "at": stamp, "ok": results[feed] == "updated",
                 "handled": state.requested_at if state else None},
            )
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--force",
        action="store_true",
        help="Refresh even if the saved download is fresh",
    )
    parser.add_argument(
        "--watch", action="store_true", help="Check periodically for expired downloads"
    )
    parser.add_argument(
        "--prepare-worker",
        action="store_true",
        help="Provision the restricted environment writer login",
    )
    args = parser.parse_args()
    engine = database_engine()
    if engine is None:
        parser.error("Configure the operator database connection")
    if args.prepare_worker:
        password = os.environ.get("DB_ENV_WRITER_PASSWORD")
        if not password:
            parser.error("Configure the environment writer password first")
        with engine.begin() as db:
            db.execute(text("SELECT pg_advisory_xact_lock(814138, 10)"))
            if not db.scalar(
                text(
                    "SELECT EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_environment')"
                )
            ):
                db.execute(text("CREATE ROLE urbantwin_environment LOGIN"))
            with db.connection.driver_connection.cursor() as cur:
                cur.execute(
                    sql.SQL("ALTER ROLE urbantwin_environment PASSWORD {}").format(
                        sql.Literal(password)
                    )
                )
            db.execute(
                text("GRANT USAGE ON SCHEMA environment TO urbantwin_environment")
            )
            db.execute(text("GRANT USAGE ON SCHEMA iot TO urbantwin_environment"))
            db.execute(text("GRANT EXECUTE ON FUNCTION iot.advance() TO urbantwin_environment"))
            db.execute(
                text(
                    "GRANT SELECT,INSERT ON environment.downloads TO urbantwin_environment"
                )
            )
            db.execute(
                text(
                    "GRANT INSERT,UPDATE,SELECT ON environment.refresh TO urbantwin_environment"
                )
            )
            db.execute(
                text(
                    "GRANT USAGE ON ALL SEQUENCES IN SCHEMA environment TO urbantwin_environment"
                )
            )
            from app.pipeline.recovery import WORKER_GRANTS
            db.execute(text(WORKER_GRANTS))
        raise SystemExit(0)
    while True:
        print(refresh(engine, args.force), flush=True)
        if not args.watch:
            break
        args.force = False
        time.sleep(300)
