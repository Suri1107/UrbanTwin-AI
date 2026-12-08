"""Reproducible virtual sensor fixtures and the independent clock worker."""

import argparse
import time

from sqlalchemy import text

from app.database import database_engine

# All seven instruments are fictional, with coordinates inside their seeded study cell.
DEVICES = [
    (
        "volume",
        "West gate loop",
        "Traffic volume",
        "vehicles/min",
        "west",
        77.582,
        12.972,
        1,
        6,
        23,
    ),
    (
        "speed",
        "East avenue radar",
        "Vehicle speed",
        "km/h",
        "east",
        77.597,
        12.976,
        1,
        18,
        46,
    ),
    (
        "pm25",
        "East garden sampler",
        "PM2.5",
        "μg/m³",
        "east",
        77.592,
        12.978,
        1,
        15,
        39,
    ),
    (
        "temp",
        "West park thermometer",
        "Temperature",
        "°C",
        "west",
        77.585,
        12.977,
        2,
        20,
        28,
    ),
    (
        "humidity",
        "East park hygrometer",
        "Humidity",
        "%",
        "east",
        77.593,
        12.974,
        2,
        51,
        77,
    ),
    (
        "rain",
        "West garden gauge",
        "Rainfall rate",
        "mm/h",
        "west",
        77.588,
        12.974,
        1,
        0,
        6,
    ),
    (
        "level",
        "East channel gauge",
        "Water level",
        "cm",
        "east",
        77.598,
        12.972,
        3,
        5,
        21,
    ),
]


def seed_network(db):
    db.execute(text("SELECT pg_advisory_xact_lock(814139,9)"))
    for ident, label, kind, unit, zone, lon, lat, minutes, low, high in DEVICES:
        p = {
            "id": "virtual-" + ident,
            "label": label,
            "kind": kind,
            "unit": unit,
            "zone": "demo-" + zone,
            "lon": lon,
            "lat": lat,
            "seconds": minutes * 60,
            "low": low,
            "high": high,
        }
        db.execute(
            text("""INSERT INTO urban.sensors(id,zone_id,kind,unit,origin,interval_seconds,geom)
            VALUES(:id,:zone,:kind,:unit,'synthetic',:seconds,ST_SetSRID(ST_MakePoint(:lon,:lat),4326))
            ON CONFLICT(id) DO NOTHING"""),
            p,
        )
        db.execute(
            text("""INSERT INTO iot.devices VALUES(:id,:label,:low,:high)
            ON CONFLICT(sensor_id) DO NOTHING"""),
            p,
        )
    if not db.scalar(text("SELECT EXISTS(SELECT FROM iot.frames)")):
        for _ in range(24):
            db.execute(text("SELECT iot.append_tick()"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--watch", action="store_true", help="Run the five-second simulation clock"
    )
    parser.add_argument(
        "--configure",
        choices=["virtual-" + d[0] for d in DEVICES],
        help="Change a sensor's sampling period as an operator",
    )
    parser.add_argument("--minutes", type=int, choices=range(1, 11))
    args = parser.parse_args()
    if bool(args.configure) != (args.minutes is not None) or (
        args.configure and args.watch
    ):
        parser.error("Use --configure SENSOR with --minutes 1..10, or run the clock")
    engine = database_engine()
    if engine is None:
        parser.error("Configure the database connection first")
    if args.configure:
        with engine.begin() as db:
            db.execute(text("SELECT pg_advisory_xact_lock(814139,9)"))
            changed = db.execute(
                text("UPDATE urban.sensors SET interval_seconds=:seconds WHERE id=:id"),
                {"seconds": args.minutes * 60, "id": args.configure},
            )
            if not changed.rowcount:
                parser.error("Seed the sensor network first")
        return
    while True:
        with engine.begin() as db:
            tick = db.scalar(text("SELECT iot.advance()"))
        if not args.watch:
            print(
                f"Committed tick {tick}"
                if tick is not None
                else "Waiting for next tick"
            )
            break
        time.sleep(5)


if __name__ == "__main__":
    main()
