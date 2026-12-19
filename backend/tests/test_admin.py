"""Production SQL with independent owner, visitor and demo sessions."""

import os
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.accounts import COOKIE, digest
from app.main import create_app
from db_fixture import isolated_database

pytestmark = pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Needs disposable PostGIS"
)
HEADERS = {"X-UrbanTwin-Request": "workspace"}
ADMIN = "/api/v1/admin/overview"
EVENT = "/api/v1/activity"


def test_owner_dashboard(monkeypatch):
    creds = {"email": "owner@example.invalid", "password": secrets.token_urlsafe(20)}
    visitor = {"email": "user@example.invalid", "password": secrets.token_urlsafe(20)}
    with isolated_database(monkeypatch) as db:
        with (
            TestClient(create_app(), headers=HEADERS) as owner,
            TestClient(create_app(), headers=HEADERS) as user,
            TestClient(create_app(), headers=HEADERS) as demo,
        ):
            assert owner.get(ADMIN).status_code == 401
            for client, account in [(owner, creds), (user, visitor)]:
                result = client.post("/api/v1/auth/signup", json={**account, "display_name": "Guest"})
                assert result.status_code == 201 and result.json()["admin"] is False
            assert demo.post("/api/v1/auth/demo").json()["admin"] is False
            with db.begin() as c:
                c.execute(text("INSERT INTO accounts.owner(user_id) SELECT id FROM urban.users WHERE email=:email"), creds)
            with pytest.raises(IntegrityError), db.begin() as c:
                c.execute(text("INSERT INTO accounts.owner(user_id) SELECT id FROM urban.users WHERE email=:email"), visitor)
            for client in [owner, user, demo]:
                assert client.get(ADMIN).status_code == 403
                with db.connect() as c:
                    assert c.scalar(text("SELECT accounts.owner_overview(:key,7,true,NULL,0,0)"),
                                    {"key": digest(client.cookies[COOKIE])}) is None
            with TestClient(create_app(), headers=HEADERS) as entrant:
                denied = entrant.post("/api/v1/auth/signin?admin=true", json=visitor)
                assert denied.status_code == 403 and COOKIE not in entrant.cookies
                assert entrant.get(ADMIN).status_code == 401
            previous = owner.cookies[COOKIE]
            assert owner.post("/api/v1/auth/signin?admin=true", json=creds).json()["admin"]
            with db.connect() as c:
                assert not c.scalar(text("SELECT EXISTS (SELECT FROM accounts.sessions WHERE token_hash=:k)"),
                                    {"k": digest(previous)})
            ops = "/api/v1/admin/operations"
            url = "/api/v1/users/travel"
            prefs = {"language":"kn","saved":[{"start":"majestic","end":"kengeri"}]}
            assert user.put(url,json=prefs).json() == prefs
            assert user.get(url).json() == prefs and not owner.get(url).json()["saved"]
            assert user.get(ops).status_code == 403
            assert user.get(ops + "?backup=true").status_code == 403
            assert "recovery" not in owner.get(ops).json()
            assert "state" in owner.get(ops + "?backup=true").json()["recovery"]
            assert owner.get(ops).json()["security"]["lifetime_hours"] == 24
            assert demo.post("/api/v1/admin/revoke/1").status_code == 403
            assert owner.get(ops).json()["requests"] > 0
            health = ops + "?health=true"
            assert user.get(health).status_code == 403
            assert demo.get(health).status_code == 403
            monitor = owner.get(health).json()["monitor"]
            assert len(monitor["checks"]) == 7
            assert all(c["status"] != "Unavailable" for c in monitor["checks"])
            assert all("?" not in r["path"] for r in monitor["routes"])
            assert owner.get(ADMIN + "?days=8").status_code == 422
            for bad in [{"action": "signin"}, {"action": "map", "user_id": 1},
                        {"action": "map", "password": "secret"}, {"action": "unknown"}]:
                invalid = user.post(EVENT, json=bad)
                assert invalid.status_code == 422 and "secret" not in invalid.text
            for action in ["metro", "map", "metro", "metro_trip"]:
                assert user.post(EVENT, json={"action": action}).status_code == 204
            assert demo.post(EVENT, json={"action": "map"}).status_code == 204
            assert user.post("/api/v1/auth/signout").status_code == 204
            assert user.post(EVENT, json={"action": "metro"}).status_code == 401
            res = owner.get(ADMIN)
            assert res.status_code == 200 and res.headers["cache-control"] == "no-store"
            for private in [creds["password"], visitor["password"], owner.cookies[COOKIE],
                            "password_hash", "token_hash", "@demo.invalid"]:
                assert private not in res.text
            overview = res.json()
            assert overview["registered"] == overview["active"] == 2
            assert overview["tabs"] == [{"tab": "metro", "total": 2}, {"tab": "map", "total": 1}]
            assert len(overview["daily"]) == 7 and overview["daily"][-1]["visits"] == 3
            assert overview["logins"] == 1
            assert user.get(ADMIN + "?engagement=true").status_code == 401
            assert demo.get(ADMIN + "?engagement=true").status_code == 403
            assert "engagement" not in overview
            assert demo.get("/api/v1/admin/hub").status_code == 403
            assert demo.get("/api/v1/users/contact").status_code == 403
            contact = {"phone": "+919000000001", "consent": False}
            assert owner.put("/api/v1/users/contact", json=contact).status_code == 422
            contact["consent"] = True
            assert owner.put("/api/v1/users/contact", json=contact).json() == {"suffix":"0001"}
            assert owner.put("/api/v1/users/contact", json={"phone":"","consent":False}).json() == {"suffix":""}
            notice = {"line":"green", "message":"Test delay"}
            assert demo.put("/api/v1/admin/notices", json=notice).status_code == 403
            assert owner.put("/api/v1/admin/notices", json=notice).status_code == 200
            assert demo.get("/api/v1/users/notices").json()[0]["message"] == "Test delay"
            with db.begin() as c:
                c.execute(text("SELECT accounts.roll_report()"))
                c.execute(text("SELECT accounts.meter('WeatherAPI')"))
            hub = owner.get("/api/v1/admin/hub").json()
            assert hub["reports"][0]["visits"] == 3 and hub["usage"][0]["calls"] == 1
            assert "phone" not in str(hub) and len(hub["stages"]) == 3
            metrics = owner.get(ADMIN + "?engagement=true").json()["engagement"]
            assert sum(c["visits"] for c in metrics["cells"]) == 3
            assert sum(c["visits"] for c in metrics["calendar"]["days"]) == 3
            assert all(a["people"] == 1 and a["returning_count"] == 0 for a in metrics["audience"])
            with db.begin() as c:
                assert c.scalar(text("SELECT accounts.engagement(:k,7,true)"),
                                {"k": digest(demo.cookies[COOKIE])}) is None
                c.execute(text("""UPDATE accounts.activity SET created_at=
                    (((now() AT TIME ZONE 'Asia/Kolkata')::date-1)+time '23:45') AT TIME ZONE 'Asia/Kolkata'
                    WHERE id=(SELECT min(id) FROM accounts.activity WHERE tab='metro')"""))
            metrics = owner.get(ADMIN + "?engagement=true&demos=true").json()["engagement"]
            assert sum(c["visits"] for c in metrics["cells"]) == 4
            days = metrics["calendar"]["days"]
            assert sum(c["visits"] for c in days) == 4
            assert len({c["day"] for c in days}) == 2
            assert any(c["hour"] == 23 and c["tab"] == "metro" for c in metrics["cells"])
            assert {a["scope"]: a["returning_count"] for a in metrics["audience"]} == {
                "all": 1, "metro": 1, "map": 0,
            }
            member = next(row for row in overview["accounts"] if row["email"] == visitor["email"])
            assert member["visits"] == 3 and not member["admin"]
            history = owner.get(ADMIN, params={"member": member["id"]}).json()
            assert history["event_count"] == 6
            assert {e["email"] for e in history["events"]} == {visitor["email"]}
            assert history["events"][0]["kind"] == "signout"
            assert owner.get(ADMIN + "?events_offset=25").json()["events"] == []
            full = owner.get(ADMIN + "?days=90&demos=true").json()
            assert full["visits"] == 4 and len(full["daily"]) == 90
            assert full["registered"] == 2 and "@demo.invalid" not in str(full)
            with db.begin() as c:
                assert c.scalar(text("SELECT accounts.visit_calendar(:k,true)"),
                                {"k": digest(demo.cookies[COOKIE])}) is None
                c.execute(text("""INSERT INTO accounts.activity (kind,tab,created_at)
                    SELECT 'view','metro',now()-interval '120 days'
                    FROM generate_series(1,2)"""))
                c.execute(text("DELETE FROM accounts.activity WHERE created_at<now()-interval '90 days'"))
            for demos, expected in [("true", 6), ("false", 3)]:
                archive = owner.get(ADMIN + "?engagement=true&demos=" + demos).json()["engagement"]
                assert sum(c["visits"] for c in archive["calendar"]["days"]) == expected
            assert user.post("/api/v1/auth/signin",json=visitor).status_code == 200
            assert owner.post("/api/v1/admin/revoke/"+str(member["id"])).json()["ended"] == 1
            assert user.get(url).status_code == 401
            with db.begin() as c:
                c.execute(text("UPDATE accounts.sessions SET expires_at=now()-interval '1 hour'"))
            assert owner.get(ADMIN).status_code == 401
