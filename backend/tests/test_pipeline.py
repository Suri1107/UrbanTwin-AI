import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from app.database import database_engine
from app.main import create_app
from app.pipeline.ingest import completed, ingest
from app.pipeline.provider import FEEDS, records, sample
from app.seed import seed
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text


def edited(download, edit):
    data = json.loads(download.body)
    edit(data)
    return replace(download, body=json.dumps(data).encode())


@pytest.mark.parametrize("name", ["weather", "air"])
def test_offline_samples_keep_exact_provider_bytes(name):
    download = sample(name)
    rows = list(records(FEEDS[name], download))
    assert len(rows) == 24
    assert all(row[1].date() == download.day and row[3] is None for row in rows)
    assert rows[0][1].tzinfo == UTC
    assert len({row[1] for row in rows}) == 24


def test_conversion_and_row_quarantine():
    def change(data):
        data["hourly_units"]["temperature_2m"] = "°F"
        data["hourly"]["time"] = [
            "2026-12-04T01:00+01:00",
            "invalid",
            "2026-12-04T02:00",
            "2026-12-04T03:00",
            "2026-12-04T04:00",
        ]
        data["hourly"]["temperature_2m"] = [68, 10, None, True, 1000]

    rows = list(records(FEEDS["weather"], edited(sample("weather"), change)))
    assert rows[0] == (0, datetime(2026, 12, 4, tzinfo=UTC), 20, None)
    assert [r[3] for r in rows[1:]] == [
        "invalid_hour",
        "missing_value",
        "invalid_number",
        "outside_range",
    ]


@pytest.mark.parametrize(
    "edit",
    [
        lambda p: p.update(longitude=200),
        lambda p: p.update(utc_offset_seconds=19800),
        lambda p: p["hourly_units"].update(pm2_5="ppm"),
        lambda p: p["hourly"].update(time=[]),
    ],
)
def test_structural_failures_reject_batch(edit):
    with pytest.raises(ValueError):
        list(records(FEEDS["air"], edited(sample("air"), edit)))


@contextmanager
def isolated_database(monkeypatch):
    """Exercise real independent commits and locks without touching an operator's observations."""
    parent = database_engine()
    assert parent is not None
    dbname = "urbantwin_pipeline_test_" + uuid4().hex
    admin = parent.execution_options(isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE {dbname} TEMPLATE template0")
    url = parent.url.set(database=dbname)
    engine = create_engine(url)
    try:
        monkeypatch.setenv("DATABASE_URL", url.render_as_string(hide_password=False))
        command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
        with engine.begin() as db:
            seed(db)
        yield engine
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.exec_driver_sql(f"DROP DATABASE {dbname}")
        parent.dispose()


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS test database"
)
def test_pipeline_replay_lineage_quarantine_and_failure(monkeypatch):
    feed = FEEDS["weather"]
    original = sample("weather")

    # Omit one hour, retain one null, append an exact duplicate and a conflicting revision.
    def partial(p):
        times, values = p["hourly"]["time"], p["hourly"][feed.key]
        times.pop()
        values.pop()
        values[1] = None
        times.extend([times[0], times[0]])
        values.extend([values[0], values[0] + 1])

    first = edited(original, partial)
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:

        def run(download):
            return ingest(engine, feed, "test", lambda: download)

        first_run = run(first)
        audit = client.get(f"/api/v1/pipelines/runs/{first_run}").json()
        assert [
            audit["run"][k] for k in ("records_read", "records_written", "duplicates", "rejected")
        ] == [25, 22, 1, 2]
        assert [q["reason"] for q in audit["quarantine"]] == ["missing_value", "conflicting_value"]
        assert sum(c["failures"] for c in audit["checks"]) == 2
        assert not completed(engine, feed, original.day)
        with ThreadPoolExecutor(2) as pool:
            replays = list(pool.map(run, [original, original]))
        assert completed(engine, feed, original.day)
        writes = [
            client.get(f"/api/v1/pipelines/runs/{i}").json()["run"]["records_written"]
            for i in replays
        ]
        assert sorted(writes) == [0, 2]
        (row,) = client.get("/api/v1/pipelines/summaries").json()
        assert row["hours"] == 24 and row["provenance"] == "modelled"
        detail = client.get(
            "/api/v1/pipelines/lineage", params={k: row[k] for k in ("source_id", "zone_id", "day")}
        ).json()
        totals = []
        for d in {h["download_id"] for h in detail}:
            payload = client.get(f"/api/v1/pipelines/downloads/{d}").content
            assert payload in (original.body, first.body)
            for hour in [h for h in detail if h["download_id"] == d]:
                assert hashlib.sha256(payload).hexdigest() == hour["sha256"]
                value = json.loads(payload)["hourly"][feed.key][hour["raw_index"]]
                assert value == hour["value"]
                totals.append(value)
        assert row["mean_value"] == pytest.approx(sum(totals) / len(totals))
        assert len({h["run_id"] for h in detail}) == 2
        malformed = replace(original, body=b"not a JSON download")
        with pytest.raises(ValueError):
            run(malformed)
        failed = client.get("/api/v1/pipelines/runs?limit=1").json()[0]
        assert failed["status"] == "failed" and failed["records_written"] == 0
        assert (
            client.get(f"/api/v1/pipelines/downloads/{failed['download_id']}").content
            == malformed.body
        )

        def invalid(p):
            p["hourly"][feed.key] = [None] * 24

        with pytest.raises(ValueError, match="all records quarantined"):
            run(edited(original, invalid))
        with pytest.raises(TimeoutError):
            ingest(engine, feed, "test", lambda: (_ for _ in ()).throw(TimeoutError()))
        failed = client.get("/api/v1/pipelines/runs?limit=1").json()[0]
        assert failed["download_id"] is None and failed["status"] == "failed"
        assert client.get("/api/v1/pipelines/summaries").json() == [row]
        with engine.connect() as db:
            assert db.scalar(text("SELECT count(*) FROM bronze.downloads")) == 4
            assert db.scalar(text("SELECT count(*) FROM bronze.quarantine")) == 26
            assert db.scalar(text("SELECT count(*) FROM silver.hourly_values")) == 24
            assert not db.scalar(
                text("SELECT has_table_privilege('urbantwin_reader','bronze.downloads','UPDATE')")
            )
