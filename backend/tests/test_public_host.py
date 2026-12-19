from fastapi.testclient import TestClient

from app.main import create_app


def test_production_blocks_demo_before_database_access(monkeypatch):
    monkeypatch.setenv("URBANTWIN_ENV", "production")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PGHOST", raising=False)
    with TestClient(create_app()) as client:
        response = client.post(
            "/api/v1/auth/demo", headers={"X-UrbanTwin-Request": "workspace"}
        )
        assert response.status_code == 404
        assert "set-cookie" not in response.headers
        assert client.get("/api/v1/ready").status_code == 503
