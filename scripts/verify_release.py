"""Exercise the seeded portfolio journey through the local web proxy."""

import csv
import json
import os
from http.cookiejar import CookieJar
from io import StringIO
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
BASE = f"http://127.0.0.1:{int(os.getenv('WEB_PORT', '5173'))}/api/v1/"


def client():
    opener = build_opener(HTTPCookieProcessor(CookieJar()))

    def call(path, payload=None, status=200, mime="application/json"):
        req = Request(BASE + path, headers={"X-UrbanTwin-Request": "workspace"})
        if payload is not None:
            req.add_header("Content-Type", "application/json")
            req.data = json.dumps(payload).encode()
        try:
            response = opener.open(req, timeout=20)
        except HTTPError as exc:
            response = exc
        with response:
            if response.status != status:
                raise RuntimeError(f"{path} returned {response.status}, expected {status}")
            if status == 204 or status >= 400:
                return None
            if response.headers.get_content_type() != mime:
                raise RuntimeError(f"Unexpected content type for {path}")
            return json.load(response) if mime == "application/json" else response.read()

    return call


def verify():
    if not __debug__:
        raise RuntimeError("Run this verification with Python assertions enabled")
    user, other = client(), client()
    version = json.loads((ROOT / "frontend/package.json").read_text())["version"]
    health = user("health")
    assert health["status"] == "ok" and health["version"] == version
    print(f"UrbanTwin {version} is available through the web proxy")
    user("reports", status=401)
    user("auth/demo", {}, 201)
    try:
        run = user("simulations", {
            "kind": "closure",
            "day": "2026-12-04",
            "road": "corridor-indiranagar--whitefield",
            "amount": 0,
        }, 201)
        assert run["outcome"][18]["unreachable"] == 1810
        answer = user("copilot", {"question": "Summarize my latest simulation."}, 201)["answer"]
        assert answer["url"] == f"/api/v1/simulations/{run['id']}"
        assert "1,810 trips had no route" in answer["text"]
        report = user("reports", {}, 201)
        path = f"reports/{report['id']}/"
        snapshot = user(path + "json")
        section = next(s for s in snapshot["sections"] if s.get("tool") == "simulation")
        assert section["text"] == answer["text"] and section["url"] == answer["url"]
        data = user(path + "csv", mime="text/csv").decode("utf-8-sig")
        rows = list(csv.DictReader(StringIO(data)))
        assert len(rows) == len(snapshot["sections"])
        assert any(r["url"] == answer["url"] and r["text"] == answer["text"] for r in rows)
        pdf = user(path + "pdf", mime="application/pdf")
        assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
        print("Verified 1,810 unreachable synthetic trips, copilot citation and JSON, CSV, PDF exports")
        other("auth/demo", {}, 201)
        try:
            other(path + "json", status=404)
        finally:
            other("auth/signout", {}, 204)
    finally:
        user("auth/signout", {}, 204)
    user(path + "json", status=401)
    print("Verified account isolation and sign-out")


if __name__ == "__main__":
    verify()
