"""Run from backend: python -m app.pipeline demo | sync | fetch --day YYYY-MM-DD | replay ID."""

import argparse
import sys
from datetime import UTC, date, datetime, timedelta
from functools import partial
from http.client import HTTPException

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.database import database_engine

from .ingest import completed, ingest
from .provider import FEEDS, Download, fetch, sample


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("demo", help="Process the two archived provider responses offline")
    commands.add_parser("sync", help="Fill incomplete UTC days in the previous seven days")
    live = commands.add_parser("fetch", help="Fetch a selected UTC day")
    live.add_argument("--day", type=date.fromisoformat, required=True)
    replay = commands.add_parser("replay", help="Reprocess an archived Bronze download")
    replay.add_argument("id", type=int)
    args = parser.parse_args()
    engine = database_engine()
    if engine is None:
        parser.error("Configure a PostgreSQL ingestion connection")
    failures = []
    try:
        if args.command == "replay":
            with engine.connect() as db:
                row = (
                    db.execute(text("SELECT * FROM bronze.downloads WHERE id=:id"), {"id": args.id})
                    .mappings()
                    .first()
                )
            if row is None:
                parser.error("Unknown Bronze download")
            feed = next(f for f in FEEDS.values() if f.source_id == row["source_id"])
            download = Download(
                bytes(row["body"]), row["request_url"], row["fetched_at"], row["requested_day"]
            )
            if download.digest != row["sha256"]:
                raise ValueError("Stored Bronze checksum mismatch")
            print(f"Replay completed in run {ingest(engine, feed, 'replay', lambda: download)}")
            return
        yesterday = datetime.now(UTC).date() - timedelta(days=1)
        for name, feed in FEEDS.items():
            days = (
                [yesterday - timedelta(days=i) for i in reversed(range(7))]
                if args.command == "sync"
                else [getattr(args, "day", yesterday)]
            )
            for day in days:
                if args.command == "sync" and completed(engine, feed, day):
                    continue
                try:
                    acquire = (
                        partial(sample, name)
                        if args.command == "demo"
                        else partial(fetch, feed, day)
                    )
                    run = ingest(engine, feed, args.command, acquire, requested_day=day if args.command != 'demo' else None)
                    print(f"{feed.source_id}: completed run {run}", flush=True)
                except (ValueError, TypeError, OSError, HTTPException, SQLAlchemyError) as exc:
                    failures.append(feed.source_id)
                    print(
                        f"{feed.source_id}: {type(exc).__name__}; inspect pipeline history",
                        file=sys.stderr,
                    )
    finally:
        engine.dispose()
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
