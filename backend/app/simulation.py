"""Deterministic hourly incremental assignment on the saved directional corridor study."""

from collections import defaultdict
from datetime import date
from heapq import heappop, heappush
from math import asin, cos, radians, sin, sqrt
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.traffic_seed import NETWORK, SOURCE

VERSION = "incremental-v1"


class Scenario(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["closure", "surge", "rainfall", "capacity"]
    day: date
    road: str = Field(min_length=1, max_length=120)
    amount: int = Field(ge=0, le=100, strict=True)

    @model_validator(mode="after")
    def units(self):
        if self.kind == "closure" and self.amount != 0:
            raise ValueError("A closure takes no amount")
        if self.kind == "rainfall" and self.amount > 60:
            raise ValueError("Use 0 to 60 mm/h")
        return self


def distance_km(a, b):
    lon1, lat1 = map(radians, a)
    lon2, lat2 = map(radians, b)
    return 12742 * asin(
        sqrt(
            sin((lat2 - lat1) / 2) ** 2
            + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
        )
    )


def shortest(graph, origin, destination, cost):
    queue = [(0, (), origin)]
    seen = set()
    while queue:
        elapsed, path, node = heappop(queue)
        if node == destination:
            return path
        if node in seen:
            continue
        seen.add(node)
        for edge, other in graph[node]:
            if other not in seen:
                heappush(queue, (elapsed + cost(edge), path + (edge,), other))
    return None


def assign(roads, demand, kind="", selected="", amount=0):
    graph = defaultdict(list)
    flow = {r["id"]: 0.0 for r in roads}
    cap = {}
    free = {}
    rain = amount if kind == "rainfall" else 0
    for r in roads:
        k = r["id"]
        cap[k] = r["capacity_vehicles_hour"] * (1 - min(0.4, 0.006 * rain))
        if kind == "capacity" and k == selected:
            cap[k] *= 1 + amount / 100
        free[k] = 60 * r["km"] / r["free_speed_kmh"] / (1 - min(0.35, 0.005 * rain))
        if kind != "closure" or k != selected:
            graph[r["from_node"]].append((k, r["to_node"]))

    def cost(k):
        return free[k] * (1 + 0.55 * (flow[k] / cap[k]) ** 4)

    trips = {
        k: round(v * (1 + amount / 100)) if kind == "surge" else v
        for k, v in demand.items()
    }
    missed = diverted = 0
    for _ in range(4):
        # Determine all paths at the same assignment step before adding its flows.
        loads = defaultdict(float)
        for r in roads:
            k = r["id"]
            qty = trips[k] / 4
            path = shortest(graph, r["from_node"], r["to_node"], cost)
            if path is None:
                missed += qty
                continue
            if path != (k,):
                diverted += qty
            for edge in path:
                loads[edge] += qty
        for k, v in loads.items():
            flow[k] += v
    total = sum(trips.values())
    routed = total - missed
    minutes = sum(flow[k] * cost(k) for k in flow)
    values = []
    for r in roads:
        k = r["id"]
        closed = kind == "closure" and selected == k
        speed = 0 if closed else r["km"] * 60 / cost(k)
        values.append(
            {
                "road_id": k,
                "volume": flow[k],
                "speed": round(speed, 2),
                "closed": closed,
                "congestion": round(100 * (1 - speed / r["free_speed_kmh"]), 2),
                "utilization": None if closed else round(flow[k] / cap[k], 3),
            }
        )
    return {
        "demand": total,
        "routed": routed,
        "unreachable": missed,
        "diverted": diverted,
        "vehicle_minutes": round(minutes, 2),
        "mean_minutes": round(minutes / routed, 3) if routed else None,
        "roads": values,
        "excess_mm": round(max(0, rain * (0.25 + 0.65 * 0.65) - 8), 2),
    }


def simulate(engine, config):
    with engine.connect() as db:
        rows = (
            db.execute(
                text("""SELECT n.id,n.name,n.from_node,n.to_node,n.sector,n.geometry,
            n.free_speed_kmh,n.capacity_vehicles_hour,h.hour,h.volume,s.seed FROM traffic.network n
            JOIN traffic.hours h ON h.road_id=n.id AND h.scenario=n.scenario
            JOIN traffic.scenarios s ON n.scenario=s.id WHERE n.scenario=:source AND h.day=:day
            ORDER BY n.id,h.hour"""),
                {"source": SOURCE, "day": config.day},
            )
            .mappings()
            .all()
        )
    roads = {}
    hourly = defaultdict(dict)
    for row in rows:
        k = row["id"]
        if k not in roads:
            roads[k] = {
                field: row[field]
                for field in (
                    "id",
                    "name",
                    "from_node",
                    "to_node",
                    "sector",
                    "geometry",
                    "free_speed_kmh",
                    "capacity_vehicles_hour",
                )
            }
            roads[k]["km"] = distance_km(*row["geometry"]["coordinates"])
        hourly[row["hour"]][k] = row["volume"]
    if (
        not rows
        or len(roads) != 12
        or any(len(hourly[h]) != len(roads) for h in range(24))
    ):
        raise HTTPException(422, "Choose a complete traffic study day.")
    if config.road not in roads:
        raise HTTPException(422, "Choose a study corridor.")
    network = list(roads.values())
    return {
        "parameters": config.model_dump(mode="json"),
        "dataset": NETWORK,
        "source": SOURCE,
        "seed": rows[0]["seed"],
        "engine": VERSION,
        "origin": "simulated",
        "timezone": "Asia/Kolkata",
        "network": network,
        "baseline": [assign(network, hourly[h]) for h in range(24)],
        "outcome": [
            assign(network, hourly[h], config.kind, config.road, config.amount)
            for h in range(24)
        ],
    }
