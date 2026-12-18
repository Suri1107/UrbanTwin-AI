import json

from fastapi.testclient import TestClient

from app import import_city_tiles as importer
from app.main import create_app


def test_import_and_serve_city_tile(tmp_path, monkeypatch):
    monkeypatch.setenv("URBANTWIN_CITY_MAP_DIR", str(tmp_path))
    revision = "20261122_124456_pt"
    template = "https://tiles.openfreemap.org/planet/" + revision + "/{z}/{x}/{y}.pbf"
    data = bytes([26, 0])
    calls = []

    def fetch(url):
        calls.append(url)
        return (
            json.dumps({"tiles": [template]}).encode()
            if url == importer.DISCOVERY
            else data
        )

    monkeypatch.setattr(importer, "fetch", fetch)
    monkeypatch.setattr(importer, "coordinates", lambda: [(14, 11730, 7596)])
    with TestClient(create_app()) as client:
        source = "/api/v1/city/tiles/source"
        assert client.get(source).json()["mode"] == "online"
        guide = "/api/v1/city/tiles/venues"
        assert client.get(guide).status_code == 404
        importer.run()
        result = client.get(source).json()
        assert result["mode"] == "local" and result["tile_count"] == 1
        assert client.get(guide).status_code == 404
        venues = {
            "revision": revision,
            "entries": [{"name": "Sample Park", "kind": "sights", "point": [77.5, 13]}],
        }
        (tmp_path / f"{revision}.venues.json").write_text(json.dumps(venues))
        assert client.get(guide).json() == venues
        url = result["tiles"][0].format(z=14, x=11730, y=7596)
        response = client.get(url)
        assert (
            response.content == data and response.headers["content-encoding"] == "gzip"
        )
        assert client.get(url.replace("7596", "7595")).status_code == 204
        assert client.get(url.replace(revision, "unused")).status_code == 404
        importer.run()
        assert calls.count(template.format(z=14, x=11730, y=7596)) == 1
        assert client.get(source).json()["sha256"] == result["sha256"]
