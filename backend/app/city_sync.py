"""One-way sync of the approved local city views to an existing Supabase dashboard."""

import hashlib
import logging
import os
from threading import Event, Thread

import psycopg
from psycopg import sql

LOG = logging.getLogger("uvicorn.error")
# Order by time/edition first so an append only changes the last page.
KEYS = {
    "weather": "edition area model_hour_ist",
    "air_quality": "edition area model_hour_ist",
    "traffic": "observed_at_ist road_id",
    "sensors": "sensor_id",
    "sensor_readings": "observed_at_ist sensor_id",
    "sensor_alerts": "id",
    "traffic_predictions": "id",
    "city_map": "osm_id kind",
    "zones": "id",
    "daily_means": "day source_id zone_id metric",
    "weather_history": "id",
    "air_history": "id",
}
PAGE = 500
INTERVAL = 60


def cloud_connection():
    host = os.environ["URBANTWIN_SYNC_HOST"]
    ref = os.environ["URBANTWIN_SYNC_REF"]
    password = os.environ["URBANTWIN_SYNC_PASSWORD"]
    if not host.endswith(".pooler.supabase.com") or not ref.isalnum() or not password:
        raise ValueError("Invalid city sync configuration")
    return psycopg.connect(
        host=host, port=5432, dbname="postgres", user="urbantwin_sync." + ref,
        password=password, sslrootcert=os.environ["URBANTWIN_SYNC_CA"], sslmode="verify-full",
        connect_timeout=8, application_name="urbantwin-city-sync", prepare_threshold=None,
        keepalives_idle=15, keepalives_interval=5, keepalives_count=3,
    )


def names(columns):
    return sql.SQL(",").join(map(sql.Identifier, columns))


def upsert(name, fields):
    keys = KEYS[name].split()
    # Take only columns present in the existing dashboard contract.
    update = [field for field in fields if field not in keys]
    return sql.SQL("""
        INSERT INTO {table} AS dst ({columns})
        SELECT {columns} FROM jsonb_populate_recordset(NULL::{table}, %s::jsonb)
        ON CONFLICT ({keys}) DO UPDATE SET {changes}
        WHERE to_jsonb(dst) IS DISTINCT FROM to_jsonb(excluded)
    """).format(
        table=sql.Identifier("urbantwin", name), columns=names(fields), keys=names(keys),
        changes=sql.SQL(",").join(
            sql.SQL("{0}=excluded.{0}").format(sql.Identifier(field)) for field in update
        ),
    )


def pages(source, name, fields):
    query = sql.SQL("""
        SELECT row_to_json(r)::text FROM (
            SELECT {} FROM {} ORDER BY {}
        ) r
    """).format(names(fields), sql.Identifier("city_sync", name), names(KEYS[name].split()))
    with source.cursor(name="city_rows") as cursor:
        cursor.execute(query)
        while rows := cursor.fetchmany(PAGE):
            yield "[" + ",".join(row[0] for row in rows) + "]"


def check_role(target):
    if target.execute("SELECT current_user").fetchone()[0] != "urbantwin_sync":
        raise RuntimeError("Unexpected sync role")


def sync_once(previous):
    """Commit records and summary counts together. Return checkpoints only after commit."""
    current = {}
    changes = {}
    with psycopg.connect(connect_timeout=5) as source:
        source.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        if not source.execute("SELECT pg_try_advisory_xact_lock(814140,1)").fetchone()[0]:
            return previous, {}
        with cloud_connection() as target:
            target.execute("SET LOCAL statement_timeout = '30s'")
            target.execute("SET LOCAL lock_timeout = '5s'")
            check_role(target)
            schema = dict(target.execute("""
                SELECT table_name,array_agg(column_name::text ORDER BY ordinal_position)
                FROM information_schema.columns WHERE table_schema='urbantwin'
                GROUP BY table_name
            """).fetchall())
            for name in KEYS:
                fields = schema[name]
                write = upsert(name, fields)
                changes[name] = 0
                for page, payload in enumerate(pages(source, name, fields)):
                    key = (name, page)
                    current[key] = hashlib.sha256(payload.encode()).digest()
                    if previous.get(key) != current[key]:
                        changes[name] += target.execute(write, (payload,)).rowcount
            counts = sql.SQL(" UNION ALL ").join(
                sql.SQL("SELECT {} AS dataset, count(*) AS n FROM {}").format(
                    sql.Literal(name), sql.Identifier("urbantwin", name)
                ) for name in KEYS
            )
            result = target.execute(sql.SQL("""
                UPDATE urbantwin.dashboard d SET row_count=c.n,
                    synced_at_ist=clock_timestamp() AT TIME ZONE 'Asia/Kolkata'
                FROM ({}) c WHERE c.dataset=d.dataset
            """).format(counts))
            if result.rowcount != len(KEYS):
                raise RuntimeError("Incomplete Supabase dashboard")
    return current, changes


def watch(stop):
    previous = {}
    while not stop.is_set():
        try:
            previous, changed = sync_once(previous)
            if changed:
                LOG.info("City sync committed %d changed rows", sum(changed.values()))
        except Exception as exc:
            # A driver exception may include row data or connection parameters.
            LOG.warning("City sync will retry in %ds (%s)", INTERVAL, type(exc).__name__)
        stop.wait(INTERVAL)


def start():
    stop = Event()
    if (os.getenv("URBANTWIN_SYNC_PASSWORD") and os.getenv("PGUSER") == "urbantwin_reader"
            and os.getenv("PGHOST") == "127.0.0.1" and os.getenv("PGDATABASE") == "urbantwin"
            and not os.getenv("DATABASE_URL") and not os.getenv("PYTEST_CURRENT_TEST")):
        Thread(target=watch, args=(stop,), daemon=True, name="city-sync").start()
    return stop


if __name__ == "__main__":
    _, counts = sync_once({})
    print("Changed city rows:", counts)
