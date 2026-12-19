"""Transactional Bronze → Silver ingestion. Gold is a view over committed Silver rows."""

import json
from .contract import inspect_schema
from collections import Counter
from collections.abc import Callable
from datetime import date

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from .provider import LAT, LON, Download, Feed, records


def archive(db: Connection, feed: Feed, download: Download) -> int:
    params = {
        "source": feed.source_id,
        "url": download.url,
        "day": download.day,
        "fetched": download.fetched_at,
        "sha": download.digest,
        "body": download.body,
    }
    db.execute(
        text("""
        INSERT INTO bronze.downloads(source_id,request_url,requested_day,fetched_at,sha256,body)
        VALUES (:source,:url,:day,:fetched,:sha,:body) ON CONFLICT DO NOTHING
    """),
        params,
    )
    return db.scalar(
        text("""
        SELECT id FROM bronze.downloads WHERE source_id=:source AND request_url=:url
          AND fetched_at=:fetched AND sha256=:sha
    """),
        params,
    )


def process(db: Connection, feed: Feed, download: Download, run: int) -> dict:
    zone = db.execute(
        text("""
        SELECT id FROM urban.zones WHERE dataset_id='blr-demo-v1'
          AND ST_Covers(geom,ST_SetSRID(ST_MakePoint(:lon,:lat),4326))
    """),
        {"lon": LON, "lat": LAT},
    ).scalar_one()
    # Table and column identifiers come only from the fixed provider registry.
    insert = text(f"""
        INSERT INTO urban.{feed.table}(source_id,zone_id,observed_at,origin,{feed.column},ingest_run_id,raw_index)
        VALUES (:source,:zone,:at,'modelled',:value,:run,:index)
        ON CONFLICT (zone_id,observed_at,source_id) DO NOTHING RETURNING id
    """)
    equivalent = text(f"""
        SELECT {feed.column}=CAST(:value AS real) FROM urban.{feed.table}
        WHERE source_id=:source AND zone_id=:zone AND observed_at=:at
    """)
    issues = Counter()
    read = written = duplicates = 0
    for index, moment, value, reason in records(feed, download):
        read += 1
        params = {
            "source": feed.source_id,
            "zone": zone,
            "at": moment,
            "value": value,
            "run": run,
            "index": index,
        }
        if reason is None:
            if db.scalar(insert, params) is not None:
                written += 1
            elif db.scalar(equivalent, params):
                duplicates += 1
            else:
                reason = "conflicting_value"
        if reason:
            issues[reason] += 1
            db.execute(
                text("INSERT INTO bronze.quarantine VALUES (:run,:index,:reason)"),
                {"run": run, "index": index, "reason": reason},
            )
    for rule in (
        "invalid_hour",
        "missing_value",
        "invalid_number",
        "outside_range",
        "conflicting_value",
    ):
        db.execute(
            text("INSERT INTO urban.quality_results(run_id,rule,failures) VALUES (:run,:rule,:n)"),
            {"run": run, "rule": rule, "n": issues[rule]},
        )
    return {
        "read": read,
        "written": written,
        "duplicates": duplicates,
        "rejected": sum(issues.values()),
    }


def ingest(engine: Engine, feed: Feed, mode: str, acquire: Callable[[], Download], *,
           requested_day: date | None = None, retry_of: int | None = None) -> int:
    source = {"source": feed.source_id}
    with engine.connect() as db:
        # Session lock spans the separate durable Bronze and atomic Silver transactions.
        db.execute(text("SELECT pg_advisory_lock(814133,hashtext(:source))"), source)
        db.commit()
        try:
            with db.begin():
                db.execute(
                    text("""
                    UPDATE urban.pipeline_runs SET status='failed',finished_at=clock_timestamp(),
                        error_message='Previous worker stopped before commit'
                    WHERE source_id=:source AND status='running'
                """),
                    source,
                )
                run = db.scalar(
                    text("""
                    INSERT INTO urban.pipeline_runs(source_id,status,mode,requested_day,retry_of) VALUES (:source,'running',:mode,:day,:parent)
                    RETURNING id
                """),
                    {**source, "mode": mode, "day": requested_day, "parent": retry_of},
                )
            try:
                download = acquire()
                with db.begin():
                    raw_id = archive(db, feed, download)
                    db.execute(
                        text("UPDATE urban.pipeline_runs SET download_id=:raw,requested_day=:day WHERE id=:run"),
                        {"raw": raw_id, "run": run, "day": download.day},
                    )
                drift = inspect_schema(feed, download)
                with db.begin():
                    db.execute(text("UPDATE urban.pipeline_runs SET drift=CAST(:drift AS jsonb) WHERE id=:run"),
                               {"drift": json.dumps(drift), "run": run})
                with db.begin():
                    stats = process(db, feed, download, run)
                    accepted = stats["written"] + stats["duplicates"]
                    watermark = db.scalar(
                        text("""
                        SELECT max(observed_at) FROM silver.hourly_values WHERE source_id=:source
                    """),
                        source,
                    )
                    if stats["written"]:
                        db.execute(
                            text("""
                            UPDATE urban.data_sources SET last_ingested_at=clock_timestamp(),
                                ingestion_status='ingested' WHERE id=:source
                        """),
                            source,
                        )
                    db.execute(
                        text("""
                        UPDATE urban.pipeline_runs SET status=:status, finished_at=clock_timestamp(),
                            records_read=:read,records_written=:written,duplicates=:duplicates,
                            rejected=:rejected,watermark=:watermark,error_message=:error WHERE id=:run
                    """),
                        {
                            **stats,
                            "run": run,
                            "watermark": watermark,
                            "status": "succeeded" if accepted else "failed",
                            "error": None if accepted else "All hourly records were quarantined",
                        },
                    )
            except Exception as exc:
                # Store bounded diagnostics, never a connection string or an SQL statement.
                message = (
                    str(exc)[:250]
                    if isinstance(exc, (TypeError, ValueError))
                    else type(exc).__name__
                )
                with db.begin():
                    db.execute(
                        text("""
                        UPDATE urban.pipeline_runs SET status='failed',finished_at=clock_timestamp(),
                            error_message=:error WHERE id=:run
                    """),
                        {"error": message, "run": run},
                    )
                raise
            if not accepted:
                raise ValueError(f"Run {run}: all records quarantined")
            return run
        finally:
            if not db.invalidated:
                db.execute(text("SELECT pg_advisory_unlock(814133,hashtext(:source))"), source)
                db.commit()


def completed(engine: Engine, feed: Feed, day: date) -> bool:
    with engine.connect() as db:
        return bool(
            db.scalar(
                text("""
            SELECT EXISTS (SELECT FROM gold.daily_means WHERE source_id=:source AND zone_id='demo-west'
                           AND day=:day AND hours=24)
        """),
                {"source": feed.source_id, "day": day},
            )
        )
