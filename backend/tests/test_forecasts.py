import os
from datetime import datetime, timedelta

import pytest
from app.forecast_model import features, fit_tree, metrics, predict
from app.main import create_app
from app.train_forecast import IST, train
from db_fixture import isolated_database
from fastapi.testclient import TestClient
from sqlalchemy import text


def test_features_ignore_target_and_future():
    target = datetime(2026, 12, 7, tzinfo=IST)
    h = {target - timedelta(hours=i): float(i) for i in range(1, 169)}
    x = features(h, target, 1000)
    assert x[3:7] == [1, 24, 168, 2]
    assert x[-1] == pytest.approx((72 + 96 + 120 + 144 + 168) / 5)
    h[target] = h[target + timedelta(hours=1)] = 99999
    assert features(h, target, 1000) == x


def test_trained_tree_uses_residual_and_handles_constant_actuals():
    rows = [([float(i >= 40)] * 8, 20 if i >= 40 else 10) for i in range(80)]
    tree = fit_tree(rows, 2)
    assert predict(tree, [0] * 8) == 10 and predict(tree, [1] * 8) == 21
    assert metrics([{"actual": 2, "tree": 4}], "tree") == {
        "n": 1,
        "mae": 2,
        "rmse": 2,
        "r2": None,
    }


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Needs isolated PostGIS"
)
def test_forecast_replay_future_isolation_and_inference(monkeypatch):
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:
        url = "/api/v1/predictions"
        assert client.get(url).status_code == 404
        with engine.begin() as db:
            mid = train(db)
            assert train(db) == mid
            tree = db.scalar(
                text("SELECT tree FROM forecast.artifacts WHERE model_id=:m"),
                {"m": mid},
            )
            assert (
                db.scalar(text("SELECT count(*) FROM urban.traffic_predictions")) == 12
            )
        report = client.get(url).json()
        assert report["scores"]["test"]["tree"]["n"] == 2016
        assert [s["count"] for s in report["splits"]] == [2016, 2880, 1152, 2016]
        road = report["roads"][0]["id"]
        samples = []
        for r in report["roads"]:
            data = client.get(f"{url}/{mid}/{r['id']}").json()
            samples += data["samples"]
            assert data["target"] == "2026-12-07T00:00:00+05:30"
        for method in ("tree", "persistence", "profile", "weekly"):
            assert metrics(samples, method) == pytest.approx(
                report["scores"]["test"][method]
            )
        assert (
            sum(abs(s["tree"] - s["actual"]) > report["threshold"] for s in samples)
            == report["anomalies"]
        )
        result = client.get(f"{url}/{mid}/{road}").json()
        assert client.get(f"{url}/{mid}/unknown").status_code == 404
        with engine.begin() as db:
            assert result["next_demand"] == pytest.approx(
                db.scalar(
                    text(
                        "SELECT volume_vehicles_hour FROM urban.traffic_predictions WHERE road_id=:r AND model_id=:m"
                    ),
                    {"r": road, "m": mid},
                )
            )
            db.execute(
                text("""UPDATE urban.traffic_observations SET volume_vehicles_hour=volume_vehicles_hour+500
                WHERE road_id=:r AND observed_at=(SELECT max(observed_at) FROM urban.traffic_observations WHERE road_id=:r)"""),
                {"r": road},
            )
            revised = train(db)
            assert revised != mid
            assert tree == db.scalar(
                text("SELECT tree FROM forecast.artifacts WHERE model_id=:id"),
                {"id": revised},
            )
        other = client.get(url).json()
        assert client.get(url, params={"model_id": mid}).json() == report
        assert (
            other["model_id"] == revised and other["threshold"] == report["threshold"]
        )
        assert other["scores"]["validation"] == report["scores"]["validation"]
        assert other["scores"]["test"] != report["scores"]["test"]
        assert client.get(f"{url}/{mid}/{road}").json() == result
