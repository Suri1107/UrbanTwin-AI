import os
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.main import create_app
from app.seed import seed
from db_fixture import isolated_database


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1",
    reason="Requires a disposable PostGIS database",
)
def test_replay_history_and_map_agree(monkeypatch):
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:
        network = client.get("/api/v1/traffic/network").json()
        assert (
            network["origin"] == "synthetic"
            and network["seed"] == 707
            and len(network["roads"]) == 12
        )
        assert {r["sector"] for r in network["roads"]} == {
            "North",
            "South",
            "East",
            "West",
        }
        road = next(r for r in network["roads"] if "Whitefield" in r["name"])

        def history(day):
            return client.get(
                "/api/v1/traffic/history", params={"road": road["id"], "day": day}
            )

        data = history("2026-12-04").json()
        assert len(data["trend"]) == 28 and len(data["hours"]) == 288
        rows = [r for r in data["hours"] if r["road_id"] == road["id"]]
        assert [r["hour"] for r in rows] == list(range(24))
        assert all(
            0 < r["speed"] <= road["free_speed_kmh"] and r["volume"] >= 0 for r in rows
        )
        assert (
            rows[18]["congestion"] > rows[3]["congestion"]
            and rows[18]["speed"] < rows[3]["speed"]
        )
        assert next(d for d in data["trend"] if d["day"] == data["day"])[
            "volume"
        ] == pytest.approx(sum(r["volume"] for r in rows) / 24, abs=0.051)
        snap = client.get("/api/v1/traffic/snapshot?hour=18").json()
        feature = next(
            f for f in snap["features"] if f["properties"]["id"] == road["id"]
        )
        last = history(network["last_day"]).json()
        expected = next(
            r for r in last["hours"] if r["road_id"] == road["id"] and r["hour"] == 18
        )
        assert (
            feature["geometry"] == road["geometry"]
            and feature["properties"]["speed"] == expected["speed"]
        )
        assert history("2026-10-01").status_code == 404
        assert (
            client.get(
                "/api/v1/traffic/history?road=missing&day=2026-12-04"
            ).status_code
            == 404
        )
        assert client.get("/api/v1/traffic/snapshot?hour=24").status_code == 422
        with engine.begin() as db:
            stats = text(
                "SELECT count(*),max(ingested_at),sum(volume_vehicles_hour),min(observed_at AT TIME ZONE 'Asia/Kolkata') FROM urban.traffic_observations"
            )
            before = db.execute(stats).one()
            assert (
                before[0] == 8064
                and before[3].date() == date(2026, 11, 9)
                and before[3].hour == 0
            )
            seed(db)
            assert db.execute(stats).one() == before
            db.execute(
                text("DELETE FROM urban.traffic_observations WHERE road_id=:r"),
                {"r": road["id"]},
            )
            seed(db)
        assert history("2026-12-04").json() == data
