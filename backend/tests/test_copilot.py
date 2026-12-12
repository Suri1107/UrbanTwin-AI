import os

import pytest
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
