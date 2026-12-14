"""Read saved chronological evaluations and infer the hour after the study."""

from fastapi import APIRouter, HTTPException

from app.forecast_model import predict
from app.train_forecast import MODEL


def routes(query):
    router = APIRouter(prefix="/api/v1/predictions", tags=["predictive analytics"])

    @router.get("")
    def summary(model_id: str | None = None):
        rows = query(
            """SELECT a.report FROM forecast.artifacts a JOIN forecast.runs r ON r.id=a.model_id
            WHERE r.model_name=:name AND r.id=coalesce(:model_id,r.id)
            ORDER BY r.trained_at DESC,r.id DESC LIMIT 1""",
            {"name": MODEL, "model_id": model_id},
        )
        if not rows:
            raise HTTPException(404, "Train the traffic model to view its evaluation.")
        return rows[0]["report"]

    @router.get("/{model_id}/{road}")
    def corridor(model_id: str, road: str):
        rows = query(
            """SELECT a.tree,c.result FROM forecast.corridors c JOIN forecast.artifacts a USING(model_id)
            WHERE model_id=:id AND road_id=:road""",
            {"id": model_id, "road": road},
        )
        if not rows:
            raise HTTPException(404, "Unknown forecast version or corridor.")
        result = rows[0]["result"]
        x = result.pop("next_features")
        demand = predict(rows[0]["tree"], x)
        return {
            **result,
            "model_id": model_id,
            "road": road,
            "origin": "synthetic",
            "next_demand": demand,
            "next_congestion": 100 * (1 - 1 / (1 + 0.55 * (demand / x[2]) ** 4)),
        }

    return router
