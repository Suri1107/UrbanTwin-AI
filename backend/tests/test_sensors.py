import os
from concurrent.futures import ThreadPoolExecutor

import pytest
from app.main import create_app
from app.sensor_engine import seed_network
from db_fixture import isolated_database
from fastapi.testclient import TestClient
from sqlalchemy import text

pytestmark = pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires isolated PostGIS"
)


def test_alerts_gaps_and_seed_replay(monkeypatch):
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:
        with engine.begin() as db:
            seed_network(db)
            assert db.scalar(text("SELECT count(*) FROM iot.frames")) == 24
            assert db.scalar(text("SELECT count(*) FROM urban.sensor_readings")) == 123
            assert (
                db.scalar(
                    text(
                        "SELECT count(*) FROM urban.sensor_alerts WHERE resolved_at IS NOT NULL"
                    )
                )
                == 3
            )
            assert not db.scalar(
                text(
                    "SELECT has_function_privilege('urbantwin_reader','iot.advance()','EXECUTE')"
                )
            )
        base = "/api/v1/sensors"
        frame = client.get(base).json()
        assert frame["tick"] == 23 and len(frame["devices"]) == 7
        assert client.get(base + "?tick=17").json()["tick"] == 17
        assert client.get(base + "?tick=99999").status_code == 404
        assert all(d["status"] == "Healthy" for d in frame["devices"])
        volume = client.get(base + "/virtual-volume/history").json()
        assert [r["tick"] for r in volume["history"] if r["reading"] is None] == list(
            range(5, 10)
        )
        assert [
            r["tick"] for r in volume["history"] if r["status"] == "Offline"
        ] == list(range(6, 10))
        for name, minute, health, raw in [
            ("speed", 12, "Fault", -5),
            ("pm25", 17, "Anomaly", 95),
        ]:
            window = client.get(
                f"{base}/virtual-{name}/history",
                params={"through": minute, "minutes": 1},
            ).json()
            assert window["history"][0]["reading"] == raw
            assert window["history"][0]["status"] == health
            assert window["alerts"][0]["resolved_at"] is None
            assert client.get(f"{base}/virtual-{name}/history").json()["alerts"][0][
                "resolved_at"
            ]
        assert client.get(base + "/unknown/history").status_code == 404
        assert client.get(base + "/virtual-temp/history?minutes=0").status_code == 422


def test_concurrent_clock_and_sample_configuration(monkeypatch):
    with isolated_database(monkeypatch) as engine:
        with engine.begin() as db:
            db.execute(
                text(
                    "UPDATE iot.frames SET emitted_at=now()-interval '10 seconds' WHERE tick=23"
                )
            )
            db.execute(
                text(
                    "UPDATE urban.sensors SET interval_seconds=600 WHERE id='virtual-temp'"
                )
            )

        def advance(_):
            with engine.begin() as db:
                return db.scalar(text("SELECT iot.advance()"))

        with ThreadPoolExecutor(2) as pool:
            result = list(pool.map(advance, range(2)))
        assert result.count(24) == 1 and result.count(None) == 1
        with engine.connect() as db:
            frames = (
                db.execute(
                    text(
                        "SELECT devices FROM iot.frames WHERE tick IN (23,24) ORDER BY tick"
                    )
                )
                .scalars()
                .all()
            )
            old, new = [next(d for d in f if d["id"] == "virtual-temp") for f in frames]
            assert (
                old["interval"] == 120
                and new["interval"] == 600
                and new["reading"] is None
            )
