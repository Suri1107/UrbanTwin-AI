"""One-time city history transfer into a freshly seeded web project."""
import os
from pathlib import Path
import re

import psycopg

# Fixed application tables only. No accounts, user content, simulations or logs.
TABLES = """urban.data_sources urban.spatial_datasets urban.zones urban.road_nodes
urban.road_segments traffic.scenarios traffic.corridors urban.traffic_observations
citymap.extract citymap.features environment.downloads bronze.downloads
urban.pipeline_runs bronze.quarantine urban.quality_results
urban.weather_observations urban.air_observations urban.model_registry
forecast.artifacts forecast.corridors urban.traffic_predictions
urban.sensors iot.devices iot.frames urban.sensor_readings urban.sensor_alerts""".split()


def transfer(src, dst):
    src.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    dst.execute("SET LOCAL statement_timeout='90s'")
    for db in (src, dst):
        if db.execute("SELECT version_num FROM public.alembic_version").fetchone() != ("0018_recovery",):
            raise ValueError("Wrong schema version")
    for table, field in (("environment.downloads", "url"), ("bronze.downloads", "request_url")):
        for (url,) in src.execute(f"SELECT DISTINCT {field} FROM {table}"):
            if not re.match(r"https://(air-quality-api|api)\.open-meteo\.com/v1/", url) or re.search(
                r"key=|token=|password=", url, re.I
            ):
                raise ValueError("Unexpected source URL")
    if src.execute("SELECT EXISTS(SELECT FROM urban.pipeline_runs WHERE error_message IS NOT NULL)").fetchone()[0]:
        raise ValueError("Review pipeline errors before publishing")
    if dst.execute("SELECT EXISTS(SELECT FROM urban.pipeline_runs) OR EXISTS(SELECT FROM iot.frames WHERE tick>=24)").fetchone()[0]:
        raise ValueError("Target already has history")
    for table in TABLES:
        print("Checking", table, flush=True)
        dst.execute(f"CREATE TEMP TABLE incoming (LIKE {table}) ON COMMIT DROP")
        with src.cursor().copy(f"COPY {table} TO STDOUT") as reader, dst.cursor().copy(
            "COPY incoming FROM STDIN"
        ) as writer:
            chunk = bytearray()
            for row in reader:
                chunk.extend(row)
                if len(chunk) >= 256000:
                    writer.write(bytes(chunk))
                    chunk.clear()
            if chunk:
                writer.write(bytes(chunk))
        total = dst.execute("SELECT count(*) FROM incoming").fetchone()[0]
        count = dst.execute(f"INSERT INTO {table} OVERRIDING SYSTEM VALUE SELECT * FROM incoming ON CONFLICT DO NOTHING").rowcount
        # Existing rows belong to the deterministic seed. Reject unexpected conflicts.
        if total != count:
            keys = dst.execute("""
                SELECT string_agg(quote_ident(a.attname), ',')
                FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
                WHERE i.indisprimary AND i.indrelid=%s::regclass
            """, (table,)).fetchone()[0]
            if not keys or dst.execute(
                f"SELECT count(*) FROM incoming JOIN {table} USING ({keys})"
            ).fetchone()[0] != total:
                raise ValueError("Unmatched history keys")
        if table == "urban.data_sources":
            dst.execute("""UPDATE urban.data_sources d SET ingestion_status=i.ingestion_status,
                        last_ingested_at=i.last_ingested_at FROM incoming i WHERE i.id=d.id
                        AND (d.last_ingested_at IS NULL OR d.last_ingested_at < i.last_ingested_at)""")
        if table == "urban.sensor_alerts":
            dst.execute("""UPDATE urban.sensor_alerts a SET resolved_at=i.resolved_at
                        FROM incoming i WHERE i.id=a.id AND i.sensor_id=a.sensor_id
                        AND i.raised_at=a.raised_at AND a.resolved_at IS NULL""")
        dst.execute("DROP TABLE pg_temp.incoming")
        print("Matched", total, "inserted", count, flush=True)
    for table in TABLES:
        seq = dst.execute("SELECT pg_get_serial_sequence(%s,attname) FROM pg_attribute WHERE attrelid=%s::regclass AND attidentity<>'' AND attname='id'", (table, table)).fetchone()
        if seq:
            dst.execute(f"SELECT setval(%s::regclass, max(id)) FROM {table} HAVING max(id)>0", seq)


def main():
    ref = os.environ["WEB_PROJECT"]
    host = os.environ["WEB_POOLER"]
    if not re.fullmatch("[a-z]{20}", ref) or not re.fullmatch(
        r"aws-\d+-ap-south-1\.pooler\.supabase\.com", host
    ) or os.environ["PGHOST"] != "127.0.0.1":
        raise ValueError("Invalid source or destination")
    with psycopg.connect(connect_timeout=6) as src, psycopg.connect(
        host=host, port=5432, dbname="postgres", user="postgres." + ref,
        password=os.environ.pop("WEB_ADMIN"), sslmode="verify-full",
        sslrootcert=str(Path(__file__).resolve().parents[1] / "backend/supabase-root.crt"),
        connect_timeout=15, prepare_threshold=None,
    ) as dst:
        transfer(src, dst)
    print("City history committed.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("Transfer stopped", type(exc).__name__, getattr(exc, "sqlstate", None))
        raise SystemExit(1) from None
