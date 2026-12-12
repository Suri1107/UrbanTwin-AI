import os

import pytest
from app.main import create_app
from app.simulation import assign
from db_fixture import isolated_database
from fastapi.testclient import TestClient


def road(k, a, b, length):
    return dict(
        id=k,
        from_node=a,
        to_node=b,
        capacity_vehicles_hour=1000,
        free_speed_kmh=40,
        km=length,
    )


def test_reroutes_conserves_and_respects_direction():
    roads = [
        road("ab", "a", "b", 1),
        road("ac", "a", "c", 1),
        road("cb", "c", "b", 1),
        road("bd", "b", "d", 1),
    ]
    trips = {"ab": 100, "ac": 0, "cb": 0, "bd": 40}
    baseline = assign(roads, trips)
    for kind in ("capacity", "surge", "rainfall"):
        assert assign(roads, trips, kind, "ab", 0) == baseline
    alt = assign(roads, trips, "closure", "ab")
    assert alt["diverted"] == 100 and alt["routed"] == 140 and alt["unreachable"] == 0
    assert (
        alt["roads"][1]["volume"] == 100
        and alt["mean_minutes"] > baseline["mean_minutes"]
    )
    isolated = assign(roads, trips, "closure", "bd")
    assert isolated["unreachable"] == 40 and isolated["routed"] == 100
    storm = assign(roads, trips, "rainfall", "ab", 60)
    assert (
        storm["excess_mm"] == 32.35 and storm["mean_minutes"] > baseline["mean_minutes"]
    )


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS"
)
def test_owned_simulation_save_and_replay(monkeypatch):
    headers = {"X-UrbanTwin-Request": "workspace"}
    with (
        isolated_database(monkeypatch),
        TestClient(create_app(), headers=headers) as one,
        TestClient(create_app(), headers=headers) as other,
    ):
        url = "/api/v1/simulations"
        p = {
            "kind": "closure",
            "day": "2026-12-04",
            "road": "corridor-indiranagar--whitefield",
            "amount": 0,
        }
        assert one.post(url, json=p).status_code == 401
        for c in (one, other):
            assert c.post("/api/v1/auth/demo").status_code == 201
        assert one.post(url, json={**p, "day": "2020-01-01"}).status_code == 422
        assert one.post(url, json={**p, "road": "unknown"}).status_code == 422
        run = one.post(url, json=p).json()
        assert len(run["baseline"]) == len(run["outcome"]) == 24
        for f in run["outcome"]:
            assert f["demand"] == f["routed"] + f["unreachable"]
        assert run["outcome"][18]["unreachable"] == 1810
        assert one.post(url, json=p).json()["outcome"] == run["outcome"]
        entry = url + "/" + str(run["id"])
        assert (
            one.get(entry).json() == run
            and one.get(entry).headers["cache-control"] == "no-store"
        )
        assert len(one.get(url).json()) == 2
        assert other.get(entry).status_code == 404 and other.get(url).json() == []
