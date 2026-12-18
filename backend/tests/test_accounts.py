"""Account lifecycle and persistent access checks against disposable databases."""

import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.accounts import COOKIE, digest
from app.main import create_app
from db_fixture import isolated_database

pytestmark = pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1",
    reason="Requires disposable PostGIS databases",
)
HEADERS = {"X-UrbanTwin-Request": "workspace"}


def test_account_lifecycle_and_private_history(monkeypatch):
    creds = {"email": "explorer@example.invalid", "password": secrets.token_urlsafe(24)}
    prefs = {
        "display_name": "City explorer",
        "settings": {"metric": "pm25", "days": 14},
    }
    with isolated_database(monkeypatch) as db:
        with (
            TestClient(create_app(), headers=HEADERS) as user,
            TestClient(create_app()) as guest,
        ):
            assert user.get("/api/v1/analytics/history").status_code == 401
            assert guest.post("/api/v1/auth/demo").status_code == 403
            registered = user.post(
                "/api/v1/auth/signup", json={**creds, "display_name": "Explorer"}
            )
            assert registered.status_code == 201, registered.text
            assert "httponly" in registered.headers["set-cookie"].lower()
            assert "samesite=strict" in registered.headers["set-cookie"].lower()
            assert registered.headers["cache-control"] == "no-store"
            assert (
                user.post(
                    "/api/v1/auth/signup", json={**creds, "display_name": "Other"}
                ).status_code
                == 409
            )
            assert user.put("/api/v1/users/me", json=prefs).json() == {
                **prefs,
                "demo": False,
                "admin": False,
            }
            second = guest.post("/api/v1/auth/demo", headers=HEADERS)
            assert second.status_code == 201 and second.json()["demo"]
            assert (
                guest.get("/api/v1/users/me").json()["settings"]["metric"]
                == "temperature"
            )
            assert user.get("/api/v1/analytics/history").json() == {
                "source_id": "cams-air",
                "unit": "µg/m³",
                "zone_id": "demo-west",
                "days": 14,
                "provenance": "modelled",
                "series": [],
            }
            token = user.cookies.get(COOKIE)
            with db.connect() as conn:
                assert conn.scalar(
                    text("SELECT password_hash FROM urban.users WHERE email=:email"),
                    creds,
                ).startswith("$2a$12$")
                assert (
                    conn.scalar(
                        text(
                            "SELECT count(*) FROM accounts.sessions WHERE token_hash=:hash"
                        ),
                        {"hash": digest(token)},
                    )
                    == 1
                )
                for table in (
                    "urban.users",
                    "accounts.sessions",
                    "urban.user_preferences",
                ):
                    assert not conn.scalar(
                        text(
                            "SELECT has_table_privilege('urbantwin_reader',:t,'SELECT')"
                        ),
                        {"t": table},
                    )
        # Fresh app instance / connection pool rehydrates the persisted session.
        with TestClient(create_app(), headers=HEADERS) as restarted:
            restarted.cookies.set(
                COOKIE, token, domain="testserver.local", path="/api/v1"
            )
            assert restarted.get("/api/v1/users/me").json() == {**prefs, "demo": False, "admin": False}
            assert restarted.post("/api/v1/auth/signout").status_code == 204
            assert restarted.get("/api/v1/analytics/history").status_code == 401
            restarted.cookies.set(
                COOKIE, token, domain="testserver.local", path="/api/v1"
            )
            assert restarted.get("/api/v1/users/me").status_code == 401
            assert restarted.post(
                "/api/v1/auth/signin", json={**creds, "email": creds["email"].upper()}
            ).json() == {**prefs, "demo": False, "admin": False}
            with db.begin() as conn:
                conn.execute(
                    text(
                        "UPDATE accounts.sessions SET expires_at=now() WHERE token_hash=:key"
                    ),
                    {"key": digest(restarted.cookies.get(COOKIE))},
                )
            assert restarted.get("/api/v1/users/me").status_code == 401


def test_rate_limit_persists_and_validation_is_private(monkeypatch):
    with (
        isolated_database(monkeypatch),
        TestClient(create_app(), headers=HEADERS) as client,
    ):
        invalid = client.post(
            "/api/v1/auth/signin",
            json={"email": "invalid", "password": "private-input"},
        )
        assert invalid.status_code == 422 and "private-input" not in invalid.text
        body = {
            "email": "rate-check@example.invalid",
            "password": secrets.token_urlsafe(24),
        }
        for _ in range(8):
            assert client.post("/api/v1/auth/signin", json=body).status_code == 401
        with TestClient(create_app(), headers=HEADERS) as fresh:
            result = fresh.post("/api/v1/auth/signin", json=body)
            assert result.status_code == 429 and int(result.headers["retry-after"]) > 0
