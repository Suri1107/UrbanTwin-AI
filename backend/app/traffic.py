"""Read the synthetic traffic study in its Bengaluru local-day boundaries."""

from datetime import date

from fastapi import APIRouter, HTTPException, Query

from app.route_conditions import enrich
from app.routing import Trip, plan
from app.traffic_seed import SOURCE


def routes(query):
    router = APIRouter(prefix="/api/v1/traffic", tags=["traffic"])

    @router.post("/route")
    def route(trip: Trip):
        return enrich(plan(trip, query), trip, query)

    @router.get("/network")
    def network():
        scenarios = query(
            "SELECT id,version,seed,timezone,first_day,last_day FROM traffic.scenarios WHERE id=:src",
            {"src": SOURCE},
        )
        if not scenarios:
            raise HTTPException(503, "The traffic scenario has not been generated.")
        return {
            **scenarios[0],
            "origin": "synthetic",
            "roads": query(
                "SELECT * FROM traffic.network WHERE scenario=:src ORDER BY name",
                {"src": SOURCE},
            ),
        }

    @router.get("/snapshot")
    def snapshot(hour: int = Query(18, ge=0, le=23)):
        rows = query(
            """SELECT n.id,n.name,n.geometry,h.day,h.hour,h.volume,h.speed,h.congestion
            FROM traffic.hours h JOIN traffic.network n ON n.id=h.road_id AND n.scenario=h.scenario
            JOIN traffic.scenarios s ON s.id=h.scenario AND h.day=s.last_day
            WHERE h.scenario=:src AND h.hour=:hour ORDER BY n.id""",
            {"src": SOURCE, "hour": hour},
        )
        return {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": r["geometry"],
                    "properties": {k: v for k, v in r.items() if k != "geometry"}
                    | {"origin": "synthetic"},
                }
                for r in rows
            ],
        }

    @router.get("/history")
    def history(road: str, day: date):
        params = {"src": SOURCE, "road": road, "day": day}
        if not query(
            "SELECT id FROM traffic.network WHERE scenario=:src AND id=:road", params
        ):
            raise HTTPException(404, "Unknown traffic corridor.")
        hours = query(
            """SELECT road_id,hour,volume,speed,congestion FROM traffic.hours
            WHERE scenario=:src AND day=:day ORDER BY hour,road_id""",
            params,
        )
        if not hours:
            raise HTTPException(404, "No synthetic traffic for this study day.")
        trend = query(
            """SELECT day,count(*) AS hours,round(avg(volume)::numeric,1) AS volume,
            round(avg(speed)::numeric,1) AS speed,round(avg(congestion),1) AS congestion FROM traffic.hours
            WHERE scenario=:src AND road_id=:road GROUP BY day ORDER BY day""",
            params,
        )
        return {
            "origin": "synthetic",
            "road": road,
            "day": day,
            "hours": hours,
            "trend": trend,
        }

    return router
