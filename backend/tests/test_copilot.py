import os

import pytest
from app.copilot import answer, restore_context
from app.main import create_app
from db_fixture import isolated_database
from fastapi.testclient import TestClient


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires PostGIS"
)
def test_private_evidence_and_saved_missing_answers(monkeypatch):
    with (
        isolated_database(monkeypatch),
        TestClient(create_app()) as user,
        TestClient(create_app()) as other,
    ):
        url = "/api/v1/copilot"
        headers = {"X-UrbanTwin-Request": "workspace"}
        assert user.get(url).status_code == 401
        for client in (user, other):
            assert client.post("/api/v1/auth/demo", headers=headers).status_code == 201
        questions = user.get(url).json()["questions"]
        for question in questions + ["Can you paint the roads?"]:
            response = user.post(url, headers=headers, json={"question": question})
            assert response.status_code == 201, response.text
        history = user.get(url)
        assert history.headers["cache-control"] == "no-store"
        turns = history.json()["turns"]
        assert len(turns) == len(questions) + 1
        assert turns[0]["answer"]["data_time"] and turns[0]["answer"]["source"]
        assert turns[-1]["answer"]["tool"] is None
        missing = next(t for t in turns if t["answer"]["tool"] == "simulation")
        assert "No saved evidence" in missing["answer"]["text"]
        assert other.get(url).json()["turns"] == []
        for turn in turns:
            evidence = turn["answer"]["url"]
            if evidence:
                assert user.get(evidence).status_code == 200, evidence

        def ask(question, parent=None, client=user, expected=201):
            res = client.post(url, headers=headers, json={"question": question, "reply_to": parent})
            assert res.status_code == expected, res.text
            return res.json()

        first = turns[0]
        morning = ask("What about 8 am?", first["id"])["answer"]
        assert morning["context"]["day"] == first["answer"]["context"]["day"]
        assert morning["context"]["hour"] == 8
        features = user.get(morning["url"]).json()["features"]
        assert len(features) == 12
        assert all(f["properties"]["hour"] == 8 and f["properties"]["sector"] for f in features)
        assert "full study hour" in ask("At 08:30?", first["id"])["answer"]["text"]

        scenario = {"kind": "closure", "day": "2026-12-04",
                    "road": "corridor-indiranagar--whitefield", "amount": 0}
        old = user.post("/api/v1/simulations", headers=headers, json=scenario).json()
        summary = ask("Summarize my latest simulation.")
        assert f"#{old['id']}" in summary["answer"]["source"]
        new = user.post("/api/v1/simulations", headers=headers,
                        json={**scenario, "kind": "surge", "amount": 10}).json()
        assert new["id"] != old["id"]
        ask("Which zone has the highest congestion?")
        follow = ask("What about 9 am?", summary["id"])
        assert follow["answer"]["url"] == summary["answer"]["url"]
        assert follow["answer"]["data_time"] == "2026-12-04T09:00:00+05:30"
        assert f"{old['outcome'][9]['unreachable']:,.0f} trips had no route" in follow["answer"]["text"]
        compare = ask("Compare with the baseline", follow["id"])["answer"]
        assert "baseline had 0 unreachable" in compare["text"]
        assert compare["context"] == {"run_id": old["id"], "hour": 9}
        assert user.get(compare["url"]).json()["id"] == old["id"]
        assert ask("Latest simulation", follow["id"])["answer"]["context"]["run_id"] == new["id"]
        assert ask(f"Simulation #{old['id']} at 12 am")["answer"]["context"]["hour"] == 0

        # A foreign reference and an unknown one must be indistinguishable.
        denied = ask("Compare with the baseline", summary["id"], other, 404)
        assert denied == ask("Compare with the baseline", 999999, other, 404)
        assert other.get(url).json()["turns"] == []
        assert other.get(compare["url"]).status_code == 404
        assert ask(f"Simulation #{old['id']}", client=other)["answer"]["url"] is None
        forged = {"question": "What about 8 am?", "context": {"run_id": old["id"]}}
        assert other.post(url, headers=headers, json=forged).status_code == 422


def test_previous_release_turns_keep_their_original_citations():
    old = {"id": 41, "question": "My latest simulation.", "answer": {
        "tool": "simulation", "data_time": "2026-12-04T12:30:00Z",
        "url": "/api/v1/simulations/19",
    }}
    assert restore_context(old)["answer"]["context"] == {"run_id": 19, "hour": 18}
    traffic = {"answer": {"tool": "traffic", "data_time": "2026-12-04T19:30:00Z",
                          "url": "/workspace?view=traffic"}}
    assert restore_context(traffic)["answer"]["url"].endswith("day=2026-12-05&hour=1")


def test_model_followups_pin_download_hour_and_locality():
    original = {
        "id": 81, "source_id": "saved-weather", "locations": {
            "Kengeri": {"times": ["2024-12-12T22:00", "2024-12-12T23:00"],
                        "values": {"temperature_2m": [19, 18], "relative_humidity_2m": [99, 87]}},
            "Whitefield": {"times": ["2024-12-12T22:00", "2024-12-12T23:00"],
                           "values": {"temperature_2m": [21, 20], "relative_humidity_2m": [66, None]}},
        },
    }

    def read(sql, feed, download):
        assert feed == "weather"
        return original if download == 81 else latest

    latest = original
    root = answer("Temperature in Kengeri?", read, "user")
    latest = {"id": 99, "source_id": "new", "locations": {}}
    follow = answer("And Whitefield?", read, "user", {"id": 1, "answer": root})
    assert "Whitefield 20 °C" in follow["text"] and "Kengeri" not in follow["text"]
    humidity = answer("Humidity?", read, "user", {"id": 2, "answer": follow})
    assert humidity["data_time"] == root["data_time"]
    assert "Whitefield unavailable" in humidity["text"]
    assert humidity["url"] == "/api/v1/environment/downloads/81"
    assert "87 %" in answer("What about Kengeri?", read, "user", {"id": 3, "answer": humidity})["text"]
    assert answer("Current temperature right now?", read, "user")["url"] is None
