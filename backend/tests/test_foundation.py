from datetime import UTC, datetime

from fastapi.testclient import TestClient

from app.main import app, create_app

client = TestClient(app)


def test_health_uses_runtime_environment_and_utc_clock(monkeypatch):
    monkeypatch.setenv("URBANTWIN_ENV", "test")
    before = datetime.now(UTC)
    response = TestClient(create_app()).get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok" and data["environment"] == "test"
    assert before <= datetime.fromisoformat(data["checked_at"]) <= datetime.now(UTC)


def test_catalog_has_unique_ids_and_attribution():
    sources = client.get("/api/v1/sources").json()
    assert len(sources) == len({s["id"] for s in sources}) == 3
    for source in sources:
        assert source["source_url"].startswith("https://") and source["license"]
        assert source["ingestion_status"] == "planned" and source["last_ingested_at"] is None


def test_category_filter():
    result = client.get("/api/v1/sources", params={"category": "weather"})
    assert result.status_code == 200
    assert [source["id"] for source in result.json()] == ["open-meteo-weather"]


def test_unknown_category_is_rejected():
    assert client.get("/api/v1/sources?category=unknown").status_code == 422


def test_openapi_and_docs():
    assert client.get("/api/docs").status_code == 200
    assert "/api/v1/sources" in client.get("/api/openapi.json").json()["paths"]
