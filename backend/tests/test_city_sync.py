import os
from pathlib import Path

import pytest
from app import city_sync
from db_fixture import isolated_database


def test_sync_is_opt_in_and_local_only(monkeypatch):
    def unexpected_thread(**kwargs):
        pytest.fail("sync thread unexpectedly started")

    monkeypatch.setattr(city_sync, "Thread", unexpected_thread)
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.delenv("URBANTWIN_SYNC_PASSWORD", raising=False)
    monkeypatch.setenv("PGHOST", "127.0.0.1")
    monkeypatch.setenv("PGDATABASE", "urbantwin")
    monkeypatch.setenv("PGUSER", "urbantwin_reader")
    city_sync.start()
    monkeypatch.setenv("URBANTWIN_SYNC_PASSWORD", "fixture")
    monkeypatch.setenv("DATABASE_URL", "postgresql://example.invalid/other")
    city_sync.start()
    monkeypatch.delenv("DATABASE_URL")
    monkeypatch.setenv("PGUSER", "postgres")
    city_sync.start()


def test_private_data_is_outside_city_sync():
    assert set(city_sync.KEYS) == {
        "air_history", "air_quality", "weather", "weather_history", "zones", "city_map",
        "traffic", "traffic_predictions", "sensors", "sensor_alerts", "sensor_readings", "daily_means",
    }
    with pytest.raises(KeyError):
        city_sync.upsert("users", ["id", "email"])


def test_outage_retries_last_committed_pages_without_logging_data(monkeypatch, caplog):
    seen = []

    def run(previous):
        seen.append(previous)
        if len(seen) == 2:
            raise ConnectionError("do-not-log")
        return {"sensor": 1}, {"sensor_readings": 2}

    class Stop:
        def is_set(self):
            return len(seen) >= 3

        def wait(self, seconds):
            assert seconds == 60

    monkeypatch.setattr(city_sync, "sync_once", run)
    city_sync.watch(Stop())
    assert seen == [{}, {"sensor": 1}, {"sensor": 1}]
    assert "do-not-log" not in caplog.text


@pytest.mark.skipif(os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Needs disposable PostGIS")
def test_city_views_and_replay_in_disposable_database(monkeypatch):
    import psycopg

    views = Path(__file__).resolve().parents[2] / "scripts" / "city_sync_views.sql"
    with isolated_database(monkeypatch) as engine:
        url = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
        with psycopg.connect(url, autocommit=True) as db:
            # A disposable test cluster need not have the operator's reader role.
            db.execute(views.read_text(encoding="utf8").split("GRANT USAGE")[0] + "COMMIT;")
            db.execute("CREATE SCHEMA urbantwin")
            for name, key in city_sync.KEYS.items():
                db.execute(f"CREATE TABLE urbantwin.{name} AS SELECT * FROM city_sync.{name} LIMIT 0")
                db.execute(f"ALTER TABLE urbantwin.{name} ADD PRIMARY KEY ({','.join(key.split())})")
            db.execute("CREATE TABLE urbantwin.dashboard(dataset text primary key,row_count bigint,synced_at_ist timestamp)")
            db.execute("INSERT INTO urbantwin.dashboard(dataset) SELECT unnest(%s::text[])", (list(city_sync.KEYS),))
            connect = psycopg.connect
            monkeypatch.setattr(city_sync.psycopg, "connect", lambda **kw: connect(url))
            monkeypatch.setattr(city_sync, "cloud_connection", lambda: connect(url))
            monkeypatch.setattr(city_sync, "check_role", lambda target: None)
            before, inserted = city_sync.sync_once({})
            assert inserted["sensor_readings"] > 0
            assert inserted["traffic"] > 0
            _, replay = city_sync.sync_once({})
            assert sum(replay.values()) == 0
            db.execute("SELECT iot.advance()")
            db.execute("UPDATE urban.sensors SET interval_seconds=interval_seconds+1 WHERE id='virtual-speed'")
            after, updates = city_sync.sync_once(before)
            assert after != before and updates["sensors"] == 1
            assert sum(city_sync.sync_once(after)[1].values()) == 0
            assert db.execute("SELECT sum(row_count) FROM urbantwin.dashboard").fetchone()[0] >= sum(inserted.values())
