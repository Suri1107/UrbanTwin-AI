"""Run-level dead letters. Only fixed provider endpoints and stored Bronze IDs are eligible."""
import argparse
import logging
import time

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.database import database_engine
from .ingest import ingest
from .provider import Download, FEEDS, fetch

WORKER_GRANTS = """
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_environment') THEN
    GRANT USAGE ON SCHEMA bronze,silver,urban TO urbantwin_environment;
    GRANT SELECT ON urban.zones,silver.hourly_values,bronze.dead_letters,
        urban.pipeline_runs,bronze.downloads TO urbantwin_environment;
    GRANT INSERT ON bronze.downloads,bronze.quarantine,urban.pipeline_runs,
        urban.quality_results TO urbantwin_environment;
    GRANT UPDATE(state,changed,attempts,detail,last_run) ON bronze.dead_letters TO urbantwin_environment;
    GRANT UPDATE(status,finished_at,error_message,download_id,requested_day,drift,records_read,
        records_written,duplicates,rejected,watermark) ON urban.pipeline_runs TO urbantwin_environment;
    GRANT SELECT(id),UPDATE(last_ingested_at,ingestion_status) ON urban.data_sources TO urbantwin_environment;
    GRANT SELECT(id,source_id,zone_id,observed_at,temperature_c),
        INSERT(source_id,zone_id,observed_at,origin,temperature_c,ingest_run_id,raw_index)
        ON urban.weather_observations TO urbantwin_environment;
    GRANT SELECT(id,source_id,zone_id,observed_at,pm25_ug_m3),
        INSERT(source_id,zone_id,observed_at,origin,pm25_ug_m3,ingest_run_id,raw_index)
        ON urban.air_observations TO urbantwin_environment;
 END IF;
END $$;
"""

BY_SOURCE = {feed.source_id: feed for feed in FEEDS.values()}


def archived(row):
    item = Download(bytes(row["body"]), row["request_url"], row["fetched_at"], row["requested_day"])
    if item.digest != row["sha256"]:
        raise ValueError("Bronze checksum mismatch")
    return item


def work_once(engine, acquire=fetch):
    with engine.begin() as db:
        job = db.execute(text("""
            WITH next_job AS (
                SELECT run_id FROM bronze.dead_letters
                WHERE state='queued' OR (state='running' AND changed<now()-interval '10 minutes')
                ORDER BY changed,run_id LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            UPDATE bronze.dead_letters q SET state='running', changed=now(),attempts=attempts+1
            FROM next_job n,urban.pipeline_runs r LEFT JOIN bronze.downloads b ON b.id=r.download_id
            WHERE q.run_id=n.run_id AND r.id=n.run_id
            RETURNING q.run_id,q.action,q.attempts,r.source_id,r.requested_day,
                      b.body,b.request_url,b.fetched_at,b.sha256
        """)).mappings().first()
    if not job:
        return False
    parent = job["run_id"]
    new_id = None
    state = "open"
    try:
        feed = BY_SOURCE[job["source_id"]]
        day = job["requested_day"]

        def load():
            return archived(job) if job["action"] == "replay" else acquire(feed, day)

        new_id = ingest(engine, feed, "retry-" + job["action"], load,
                        requested_day=day, retry_of=parent)
        with engine.connect() as db:
            result = db.execute(text("""
                SELECT rejected,(SELECT count(*) FROM silver.hourly_values WHERE source_id=:source
                  AND zone_id='demo-west' AND (observed_at AT TIME ZONE 'UTC')::date=:day) AS hours
                FROM urban.pipeline_runs WHERE id=:id
            """), {"id": new_id, "source": feed.source_id, "day": day}).one()
        if result.rejected or result.hours != 24:
            detail = f"{result.rejected} rejected · {result.hours}/24 hours present"
        else:
            state, detail = "resolved", "All rows accepted or already present"
    except Exception as exc:
        detail = "Retry failed · " + type(exc).__name__
    with engine.begin() as db:
        db.execute(text("""
            UPDATE bronze.dead_letters SET state=:state,detail=:detail,changed=now(),
              last_run=(SELECT max(id) FROM urban.pipeline_runs WHERE retry_of=:parent)
            WHERE run_id=:parent AND attempts=:attempt AND state='running'
        """), {"state": state, "detail": detail, "parent": parent, "attempt": job["attempts"]})
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--watch", action="store_true")
    args = parser.parse_args()
    engine = database_engine()
    if engine is None:
        parser.error("Configure the pipeline worker database connection")
    while True:
        try:
            busy = work_once(engine)
        except SQLAlchemyError:
            if not args.watch:
                raise
            logging.warning("Queue unavailable, retrying in five seconds")
            busy = False
        if not args.watch:
            break
        time.sleep(1 if busy else 5)
