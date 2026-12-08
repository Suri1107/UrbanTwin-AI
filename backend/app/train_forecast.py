"""Train once from a transactionally consistent, versioned Bengaluru study."""

import hashlib
import json
from collections import defaultdict
from datetime import datetime, time, timedelta, timezone
from math import ceil

from sqlalchemy import text

from app.database import database_engine
from app.forecast_model import (
    FEATURES,
    HOUR,
    METHODS,
    features,
    fit_tree,
    metrics,
    predict,
)
from app.traffic_seed import SOURCE

IST = timezone(timedelta(hours=5, minutes=30))
MODEL = "hourly-demand-cart-v1"


def train(db):
    db.execute(text("SELECT pg_advisory_xact_lock(814140,10)"))
    rows = (
        db.execute(
            text("""SELECT h.road_id,n.name,n.capacity_vehicles_hour AS capacity,
        h.day,h.hour,h.volume,s.version,s.seed FROM traffic.hours h JOIN traffic.network n
        ON n.id=h.road_id AND n.scenario=h.scenario JOIN traffic.scenarios s ON s.id=h.scenario
        WHERE h.scenario=:src ORDER BY h.road_id,h.day,h.hour"""),
            {"src": SOURCE},
        )
        .mappings()
        .all()
    )
    if not rows:
        raise ValueError("Seed the traffic study before training")
    series = defaultdict(dict)
    roads = {}
    digest = hashlib.sha256()
    for row in rows:
        road = row["road_id"]
        stamp = datetime.combine(row["day"], time(row["hour"]), tzinfo=IST)
        series[road][stamp] = float(row["volume"])
        roads[road] = {
            "id": road,
            "name": row["name"],
            "capacity": int(row["capacity"]),
        }
        digest.update(json.dumps(list(row.values()), default=str).encode() + b"\n")
    fingerprint = digest.hexdigest()
    version = "1.1-" + fingerprint[:16]
    model_id = MODEL + "-" + version
    if db.scalar(
        text("SELECT EXISTS(SELECT FROM forecast.artifacts WHERE model_id=:id)"),
        {"id": model_id},
    ):
        return model_id
    start = min(min(h) for h in series.values())
    end = start + timedelta(days=28)
    if len(series) != 12 or any(
        len(h) != 672 or min(h) != start or max(h) != end - HOUR
        for h in series.values()
    ):
        raise ValueError(
            "Expected four complete, aligned study weeks on twelve corridors"
        )
    train_start = start + timedelta(days=7)
    val_start = start + timedelta(days=17)
    test_start = start + timedelta(days=21)
    splits = {"train": [], "validation": [], "test": []}
    for road, h in series.items():
        for target, actual in h.items():
            if target < train_start:
                continue
            x = features(h, target, roads[road]["capacity"])
            group = (
                "train"
                if target < val_start
                else "validation"
                if target < test_start
                else "test"
            )
            splits[group].append((road, target, x, actual))
    training = [(x, y - x[-1]) for _, _, x, y in splits["train"]]
    candidates = []
    best = None
    for depth in (0, 2, 4, 6):
        tree = fit_tree(training, depth)
        score = sum(
            abs(predict(tree, x) - y) for _, _, x, y in splits["validation"]
        ) / len(splits["validation"])
        candidates.append({"depth": depth, "mae": score})
        if best is None or score < best[0]:
            best = score, depth, tree
    _, depth, tree = best
    records = {}
    for phase in ("validation", "test"):
        records[phase] = [
            {
                "road": road,
                "time": t.isoformat(),
                "actual": y,
                "persistence": x[3],
                "weekly": x[5],
                "profile": x[-1],
                "tree": predict(tree, x),
            }
            for road, t, x, y in splits[phase]
        ]
    residuals = sorted(abs(r["tree"] - r["actual"]) for r in records["validation"])
    limit = residuals[ceil(0.95 * len(residuals)) - 1]
    for r in records["test"]:
        r["anomaly"] = abs(r["tree"] - r["actual"]) > limit
    scores = {
        phase: {m: metrics(items, m) for m in METHODS}
        for phase, items in records.items()
    }
    bounds = [start, train_start, val_start, test_start, end]
    report = {
        "model_id": model_id,
        "origin": "synthetic",
        "source": SOURCE,
        "generator": rows[0]["version"],
        "seed": rows[0]["seed"],
        "sha256": fingerprint,
        "features": FEATURES,
        "depth": depth,
        "candidates": candidates,
        "scores": scores,
        "threshold": limit,
        "splits": [
            {
                "name": k,
                "start": a.date().isoformat(),
                "end": (b - HOUR).date().isoformat(),
                "count": int((b - a) / HOUR) * len(roads),
            }
            for k, a, b in zip(
                ("warm-up", "train", "validation", "test"), bounds[:-1], bounds[1:]
            )
        ],
        "roads": list(roads.values()),
        "anomalies": sum(r["anomaly"] for r in records["test"]),
    }
    db.execute(
        text(
            """INSERT INTO urban.model_registry VALUES(:id,:name,:version,now(),'synthetic',CAST(:metrics AS jsonb),:uri)"""
        ),
        {
            "id": model_id,
            "name": MODEL,
            "version": version,
            "metrics": json.dumps(scores),
            "uri": "postgresql:forecast.artifacts/" + model_id,
        },
    )
    db.execute(
        text(
            """INSERT INTO forecast.artifacts VALUES(:id,CAST(:tree AS jsonb),CAST(:report AS jsonb))"""
        ),
        {"id": model_id, "tree": json.dumps(tree), "report": json.dumps(report)},
    )
    for road, h in series.items():
        samples = [r for r in records["test"] if r["road"] == road]
        peak = [r for r in samples if int(r["time"][11:13]) in (8, 9, 10, 17, 18, 19)]
        off = [
            r for r in samples if int(r["time"][11:13]) not in (8, 9, 10, 17, 18, 19)
        ]
        x = features(h, end, roads[road]["capacity"])
        result = {
            "samples": samples,
            "peak": metrics(peak, "tree"),
            "off_peak": metrics(off, "tree"),
            "next_features": x,
            "target": end.isoformat(),
            "issued": (end - HOUR).isoformat(),
        }
        db.execute(
            text(
                "INSERT INTO forecast.corridors VALUES(:id,:road,CAST(:result AS jsonb))"
            ),
            {"id": model_id, "road": road, "result": json.dumps(result)},
        )
        db.execute(
            text("""INSERT INTO urban.traffic_predictions(model_id,road_id,issued_at,target_at,volume_vehicles_hour)
            VALUES(:id,:road,:issued,:target,:volume)"""),
            {
                "id": model_id,
                "road": road,
                "issued": end - HOUR,
                "target": end,
                "volume": predict(tree, x),
            },
        )
    return model_id


if __name__ == "__main__":
    engine = database_engine()
    if engine is None:
        raise SystemExit("Configure the operator database connection")
    with engine.begin() as db:
        print(train(db))
