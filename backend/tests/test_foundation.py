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
    assert len(sources) == len({s["id"] for s in sources}) == 4
    for source in sources:
        assert source["source_url"].startswith("https://") and source["license"]
        assert (source["ingestion_status"] == "planned") == (source["last_ingested_at"] is None)


def test_category_filter():
    result = client.get("/api/v1/sources", params={"category": "weather"})
    assert result.status_code == 200
    assert [source["id"] for source in result.json()] == ["open-meteo-weather"]


def test_unknown_category_is_rejected():
    assert client.get("/api/v1/sources?category=unknown").status_code == 422


def test_openapi_and_docs():
    assert client.get("/api/docs").status_code == 200
    assert "/api/v1/sources" in client.get("/api/openapi.json").json()["paths"]


def test_catalog_only_mode(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PGHOST", raising=False)
    with TestClient(create_app()) as offline:
        assert offline.get("/api/v1/sources").status_code == 200
        assert offline.get("/api/v1/zones").status_code == 503
        assert offline.get("/api/v1/ready").status_code == 503
        assert not offline.get("/api/v1/health").json()["spatial_database_configured"]


def test_database_outage_keeps_liveness_independent(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://localhost:1/urbantwin")
    with TestClient(create_app()) as unavailable:
        assert unavailable.get("/api/v1/health").status_code == 200
        probe = unavailable.get("/api/v1/ready")
        assert probe.status_code == 503 and probe.json() == {"status": "unavailable"}
        assert probe.headers["cache-control"] == "no-store"
        assert unavailable.get("/api/v1/sources").status_code == 503
        assert unavailable.get("/api/v1/zones").status_code == 503
