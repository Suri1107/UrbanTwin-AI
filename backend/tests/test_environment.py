import hashlib
import json
import os
from datetime import datetime
from urllib.error import URLError

import pytest
from app.environment_ingest import FIELDS, SITES, normalize, refresh
from app.main import create_app
from db_fixture import isolated_database
from fastapi.testclient import TestClient
from sqlalchemy import text


def body(feed):
    docs = []
    for i, (lat, lon) in enumerate(SITES.values()):
        units = {"time": "iso8601", **{k: v[1] for k, v in FIELDS[feed].items()}}
        hours = {
            "time": ["2026-12-07T00:00", "2026-12-07T01:00"],
            **{k: [0, None] for k in FIELDS[feed]},
        }
        docs.append(
            {
                "latitude": lat,
                "longitude": lon,
                "location_id": i,
                "timezone": "GMT",
                "utc_offset_seconds": 0,
                "hourly_units": units,
                "hourly": hours,
            }
        )
    return json.dumps(docs).encode()


@pytest.mark.parametrize("damage", ["units", "order", "coordinate", "time", "bounds"])
def test_reject_invalid_weather_fields(damage):
    doc = json.loads(body("weather"))
    if damage == "units":
        doc[0]["hourly_units"]["precipitation"] = "inch"
    if damage == "order":
        doc.reverse()
    if damage == "coordinate":
        doc[0]["latitude"] = 0
    if damage == "time":
        doc[0]["hourly"]["time"].reverse()
    if damage == "bounds":
        doc[0]["hourly"]["relative_humidity_2m"][1] = 101
    with pytest.raises(ValueError):
        normalize(json.dumps(doc).encode(), "weather")


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Needs disposable PostGIS"
)
def test_cache_offline_replay_and_edition(monkeypatch):
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:
        api = "/api/v1/environment"
        initial = client.get(api).json()
        assert set(initial["feeds"]) == {"weather", "air"}

        def download(url):
            return body("air" if "air-quality" in url else "weather")

        assert refresh(engine, fetch=download) == {
            "weather": "updated",
            "air": "updated",
        }
        assert refresh(
            engine, fetch=lambda url: pytest.fail("cache hit made a provider call")
        ) == {"weather": "cached", "air": "cached"}
        saved = client.get(api).json()
        for key, feed in saved["feeds"].items():
            assert len(feed["locations"]) == 5
            raw = client.get(api + "/downloads/" + str(feed["id"]))
            assert hashlib.sha256(raw.content).hexdigest() == feed["sha256"]
            assert raw.headers["etag"] == '"' + feed["sha256"] + '"'
            assert raw.content == body(key)

        def unavailable(url):
            if "air-quality" in url:
                raise URLError("offline")
            return body("weather")

        with engine.begin() as db:
            db.execute(
                text(
                    "UPDATE environment.refresh SET attempted_at=now()-interval '61 minutes'"
                )
            )
        assert refresh(engine, fetch=unavailable) == {
            "weather": "updated",
            "air": "fallback",
        }
        response = client.get(api)
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["content-encoding"] == "gzip"
        fallback = response.json()["feeds"]["air"]
        assert refresh(
            engine, fetch=lambda url: pytest.fail("retried during backoff")
        ) == {
            "weather": "cached",
            "air": "fallback",
        }
        assert fallback["id"] == saved["feeds"]["air"]["id"] and not fallback["ok"]
        assert fallback["locations"]["Whitefield"]["values"]["us_aqi"] == [0, None]
        cutoff = max(
            datetime.fromisoformat(f["fetched_at"]) for f in initial["feeds"].values()
        )
        archive = client.get(api, params={"as_of": cutoff.isoformat()}).json()
        assert {f["id"] for f in archive["feeds"].values()} == {
            f["id"] for f in initial["feeds"].values()
        }
        assert (
            client.get(api, params={"as_of": "2026-11-01T00:00:00"}).status_code == 422
        )
        assert client.get(api + "/downloads/99999999").status_code == 404

        # Retain a request arriving during a download, even with clock skew.
        def during_fetch(url):
            if "air-quality" not in url:
                with engine.begin() as other:
                    other.execute(text("""UPDATE environment.refresh
                        SET requested_at=now()-interval '1 minute' WHERE feed='weather'"""))
            raise URLError("offline")

        refresh(engine, force=True, fetch=during_fetch)
        with engine.connect() as db:
            assert db.scalar(text("SELECT requested_at FROM environment.refresh WHERE feed='weather'"))
        assert refresh(engine, fetch=download)["weather"] == "updated"
        with engine.connect() as db:
            assert db.scalar(text("SELECT requested_at FROM environment.refresh WHERE feed='weather'")) is None
            assert not db.scalar(
                text(
                    "SELECT has_table_privilege('urbantwin_reader','environment.downloads','INSERT')"
                )
            )
