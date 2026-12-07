import json
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import create_app
from app.map_import import BOUNDS, height, load
from db_fixture import isolated_database


@pytest.mark.parametrize(
    "tags,expected",
    [
        ({"height": "30 ft", "building:levels": "7"}, 9.144),
        ({"height": "12 m"}, 12),
        ({"building:levels": "4"}, 12),
        ({"height": "unknown"}, None),
    ],
)
def test_building_height(tags, expected):
    value, _ = height(tags)
    if expected is None:
        assert value is None
    else:
        assert value == pytest.approx(expected)


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1",
    reason="Requires disposable PostGIS database",
)
def test_map_snapshot_clipping_replay_and_fallback(monkeypatch):
    points = [
        (77.581, 12.972),
        (77.596, 12.972),
        (77.582, 12.973),
        (77.583, 12.974),
        (77.584, 12.973),
    ]
    nodes = [
        {"type": "node", "id": i, "lon": x, "lat": y}
        for i, (x, y) in enumerate(points, 1)
    ]
    common = {"type": "way", "version": 1, "timestamp": "2026-12-01T00:00:00Z"}
    ways = [
        {
            **common,
            "id": 1,
            "nodes": [1, 2],
            "tags": {"highway": "primary", "name": "Test road"},
        },
        {
            **common,
            "id": 2,
            "nodes": [3, 4, 5, 3],
            "tags": {"building": "yes", "building:levels": "3"},
        },
    ]

    def payload(ways):
        return json.dumps({"bounds": BOUNDS, "elements": nodes + ways}).encode()

    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:

        def rows(query=""):
            response = client.get("/api/v1/city/map" + query)
            assert response.status_code == 200, response.text
            return {f["id"]: f for f in response.json()["features"]}

        fallback = rows()
        assert len(fallback) == 6 and all(
            f["properties"]["source"] == "Synthetic study fixture"
            for f in fallback.values()
        )
        counts, sha = load(engine, payload(ways))
        assert counts == {"road": 1, "building": 1}
        assert load(engine, payload(ways)) == (counts, sha)
        with pytest.raises(ValueError, match="both mapped roads and buildings"):
            load(engine, payload(ways[:1]))
        all_rows = rows()
        assert len(all_rows) == 4
        west = rows("?zone=demo-west")
        assert (
            "demo-east" not in west
            and west["osm-road-1"]["properties"]["length_m"]
            < all_rows["osm-road-1"]["properties"]["length_m"]
        )
        assert west["osm-building-2"]["properties"]["height_m"] == 9
        assert west["osm-building-2"]["properties"]["sha256"] == sha
        assert client.get("/api/v1/city/map?zone=missing").status_code == 404
        with engine.connect() as db:
            assert db.scalar(text("SELECT count(*) FROM citymap.extract")) == 1
            assert not db.scalar(
                text(
                    "SELECT has_table_privilege('urbantwin_reader','citymap.features','UPDATE')"
                )
            )
