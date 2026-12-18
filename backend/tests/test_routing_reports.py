"""Directed distance, traffic evidence and account-scoped exports."""

import csv
import json
import os
import secrets
from array import array
from io import BytesIO, StringIO

import pytest
from app import routing
from app.environment_ingest import refresh
from app.main import create_app
from db_fixture import isolated_database
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import text


def street_data():
    # 0->1->3 is shorter than 0->2->3, but has a lower speed limit.
    return array(
        "I",
        [
            4,
            4,
            77500000,
            12980000,
            77501000,
            12980000,
            77501000,
            12981000,
            77502000,
            12980000,
            0,
            2,
            3,
            4,
            4,
            1,
            1100,
            20,
            2,
            1500,
            40,
            3,
            1100,
            20,
            3,
            1500,
            40,
            0,
            0,
            1,
            2,
            4,
            0,
            1100,
            20,
            0,
            1500,
            40,
            1,
            1100,
            20,
            2,
            1500,
            40,
        ],
    ).tobytes()


def test_routes(monkeypatch, tmp_path):
    s = routing.Streets(BytesIO(street_data()))
    with pytest.raises(HTTPException, match="connected route"):
        s.path(3, 0)
    with pytest.raises(HTTPException, match="800 m"):
        s.snap((77.7, 13))
    with pytest.raises(HTTPException, match="800 m") as far:
        s.snap((77.49, 12.98))
    assert far.value.headers["X-UrbanTwin-Wider-Search"] == "available"
    assert s.snap((77.49, 12.98), True)[0] == 0
    monkeypatch.setattr(routing, "source", lambda: {"revision": "test"})
    monkeypatch.setattr(routing, "archive_dir", lambda: tmp_path)
    (tmp_path / "test.roads").write_bytes(street_data())
    monkeypatch.setenv("TOMTOM_API_KEY", "test")

    def unavailable(*args, **kwargs):
        raise OSError()

    monkeypatch.setattr(routing, "urlopen", unavailable)

    def study(sql, params):
        return [
            {"sector": name, "loss": 50} for name in ("West", "North", "East", "South")
        ]

    trip = routing.Trip(start=s.points[0], end=s.points[3])
    assert routing.station_routes(trip)["walking"] is None
    (tmp_path / "test.walk").write_bytes(street_data())
    directions = routing.station_routes(trip)
    assert directions["walking"]["minutes"] == 3
    assert directions["vehicle"]["metres"] == 220
    assert sum(step["metres"] for step in directions["walking"]["steps"]) == 220
    assert directions["vehicle"]["points"] == [s.points[i] for i in (0,1,3)]
    routing.graph.cache_clear()
    result = routing.plan(trip, study)
    assert not result["live"] and result["snap"] == [0, 0]
    first, second = result["routes"]
    assert first["km"] == 0.22 and first["level"] == "Heavy"
    assert first["parts"][0]["points"] == [s.points[i] for i in [0, 1, 3]]
    assert second["km"] == 0.3 and second["delay"] < first["delay"]
    rebuilt = routing.plan(trip, study)
    assert (
        rebuilt["routes"] == result["routes"]
        and rebuilt["routes"] is not result["routes"]
    )
    file = tmp_path / "test.roads"
    graph = routing.graph(file, file.stat().st_mtime_ns)
    assert graph.study_paths.cache_info().hits == 1

    def clear_roads(sql, params):
        return [{**row, "loss": 0} for row in study(sql, params)]

    assert routing.plan(trip, clear_roads)["routes"][0]["delay"] == 0
    assert graph.study_paths.cache_info().misses == 2
    assert graph.shortest.cache_info().hits == 1
    assert (
        routing.graph(file, file.stat().st_mtime_ns + 1)
        .study_paths.cache_info()
        .currsize
        == 0
    )
    with pytest.raises(HTTPException, match="40 m"):
        routing.plan(routing.Trip(start=trip.start, end=trip.start), study)
    with pytest.raises(ValueError):
        routing.Trip(start=[0, 0], end=trip.end)


def test_local_junctions_change_speed_in_the_same_sector():
    s = routing.Streets(BytesIO(street_data()))
    # Split a single-sector road into three 220 m stretches.
    s.points = [(77.5 + i * .002, 12.98) for i in range(4)]
    path = [(i, i+1, 2200, 45) for i in range(3)]
    s.speeds = {45}
    s.waits = bytearray([0, 0, 18, 0])
    route = s.describe(path, {"West": .8}, "Test")
    assert [p["level"] for p in route["parts"]] == ["Light", "Heavy", "Light"]
    assert sum(p["metres"] for p in route["parts"]) == 660
    assert route["parts"][1]["speed"] < route["parts"][0]["speed"]
    assert route["parts"][1]["delay_s"] > 10
    assert s.describe(path, {"West": 1}, "Test")["delay"] == 0


def test_shortest_time_prices_junction_on_arrival_in_both_directions():
    s = routing.Streets(BytesIO(street_data()))
    # Add a long stop to the faster branch in this small directed fixture.
    costs = routing.profile({"West": .68}, s.speeds)
    assert s.path(0, 3, costs)[0][1] == 2
    s.waits[2] = 25
    assert s.path(0, 3, costs)[0][1] == 1


def test_live_overlap_preserves_major_section_and_unreported_gaps():
    points = [(77.5 + i * .001, 12.98) for i in range(6)]
    sections = [
        dict(sectionType="TRAFFIC", startPointIndex=a, endPointIndex=b, magnitudeOfDelay=m)
        for a, b, m in [(1, 4, 2), (2, 3, 3), (4, 5, 4)]
    ]
    parts = routing.traffic_sections(points, sections, 550)
    assert [p["level"] for p in parts] == [
        "Route", "Moderate", "Heavy", "Moderate", "Indefinite"
    ]
    assert sum(p["metres"] for p in parts) == pytest.approx(550)
    assert parts[2]["points"] == points[2:4]


def test_live_sections(monkeypatch):
    def reply(url, timeout):
        assert "12.980000,77.500000:12.990000,77.510000" in url
        assert "maxAlternatives=2" in url
        points = [
            {"latitude": 12.98 + i * 0.005, "longitude": 77.5 + i * 0.005}
            for i in range(3)
        ]
        return BytesIO(
            json.dumps(
                {
                    "routes": [
                        {
                            "summary": {
                                "liveTrafficIncidentsTravelTimeInSeconds": 480,
                                "noTrafficTravelTimeInSeconds": 240,
                                "lengthInMeters": 1800,
                            },
                            "sections": [
                                {
                                    "sectionType": "TRAFFIC",
                                    "startPointIndex": 1,
                                    "endPointIndex": 2,
                                }
                            ],
                            "legs": [{"points": points}],
                        }
                    ]
                }
            ).encode()
        )

    monkeypatch.setattr(routing, "urlopen", reply)
    trip = routing.Trip(start=(77.5, 12.98), end=(77.51, 12.99))
    (route,) = routing.live_routes(trip, "test")
    assert route["delay"] == 4 and route["level"] == "Heavy"
    assert [p["level"] for p in route["parts"]] == ["Route", "Delay"]


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS"
)
def test_reports_and_refresh(monkeypatch):
    headers = {"X-UrbanTwin-Request": "workspace"}
    with (
        isolated_database(monkeypatch) as db,
        TestClient(create_app(), headers=headers) as user,
        TestClient(create_app(), headers=headers) as other,
    ):
        path = "/api/v1/reports"
        queue = "/api/v1/pipelines/refresh"
        assert user.get(path).status_code == 401
        route_url = "/api/v1/traffic/route"
        trip = {"start": [77.5, 12.98], "end": [77.6, 12.98], "hour": 18}
        assert user.post(route_url, json=trip).status_code == 401
        user.post(
            "/api/v1/auth/signup",
            json={
                "email": "reports@example.invalid",
                "password": secrets.token_urlsafe(24),
                "display_name": "River",
            },
        )
        other.post("/api/v1/auth/demo")
        assert (
            user.post(
                route_url, json=trip, headers={"X-UrbanTwin-Request": ""}
            ).status_code
            == 403
        )
        invalid = user.post(route_url, json={**trip, "start": [70.12345, 12.98]})
        assert invalid.status_code == 422 and "70.12345" not in invalid.text
        assert invalid.headers["cache-control"] == "no-store"
        assert (
            user.post(route_url, json={**trip, "end": trip["start"]}).status_code == 422
        )
        assert other.post(queue).status_code == 403

        def offline(url):
            raise OSError()

        refresh(db, fetch=offline)
        with db.begin() as conn:
            conn.execute(
                text(
                    "UPDATE environment.refresh SET attempted_at=now()-interval '10 minutes'"
                )
            )
        assert user.post(queue).json() == {"queued": True}
        assert user.post(queue).json() == {"queued": False}
        assert set(refresh(db, fetch=offline).values()) == {"fallback"}
        monitor = user.get("/api/v1/pipelines/monitor").json()
        assert all(f["requested_at"] is None for f in monitor["feeds"])
        saved = user.post(path)
        assert saved.status_code == 201, saved.text
        rid = saved.json()["id"]
        assert user.get(path).json()[0]["id"] == rid
        assert other.get(path).json() == []
        item = f"{path}/{rid}/"
        assert other.get(item + "pdf").status_code == 404
        snapshot = user.get(item + "json").json()
        records = list(
            csv.DictReader(StringIO(user.get(item + "csv").content.decode("utf-8-sig")))
        )
        assert len(records) == len(snapshot["sections"]) == 9
        assert records[0]["generated_at"] == snapshot["generated_at"]
        assert [r["text"] for r in records] == [r["text"] for r in snapshot["sections"]]
        assert user.get(item + "pdf").content.startswith(b"%PDF")
        assert user.get(item + "json").json() == snapshot
