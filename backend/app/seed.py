"""Idempotently load the source registry and the synthetic Bengaluru topology fixture."""
import json
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.database import database_engine
from app.traffic_seed import seed_traffic
from app.environment_ingest import seed_archive
from app.sensor_engine import seed_network

DATASET = "blr-demo-v1"
NODES = [
    ("west-a", 77.582, 12.971), ("west-b", 77.586, 12.976),
    ("east-c", 77.594, 12.976), ("east-d", 77.598, 12.971),
]
EDGES = [
    ("west", "west-a", "west-b"), ("north", "west-b", "east-c"),
    ("east", "east-c", "east-d"), ("south", "east-d", "west-a"),
]


def seed(connection: Connection) -> None:
    connection.execute(text("SELECT pg_advisory_xact_lock(814132, 2)"))
    sources = json.loads(Path(__file__).with_name("catalog.json").read_bytes())
    connection.execute(text("""
        INSERT INTO urban.data_sources
          (id, name, provider, category, provenance, license, source_url, coverage, planned_frequency, description)
        VALUES (:id, :name, :provider, :category, :provenance, :license, :source_url,
                :coverage, :planned_frequency, :description) ON CONFLICT (id) DO NOTHING
    """), sources)
    connection.execute(text("""
        INSERT INTO urban.spatial_datasets (id,label,origin,version)
        VALUES (:dataset,'Bengaluru synthetic study network','synthetic','1')
        ON CONFLICT (id) DO NOTHING
    """), {"dataset": DATASET})
    for name, west, east in [("West", 77.58, 77.59), ("East", 77.59, 77.60)]:
        connection.execute(text("""
            INSERT INTO urban.zones (id,dataset_id,name,geom)
            VALUES (:id,:dataset,:name,ST_MakeEnvelope(:west,12.97,:east,12.98,4326))
            ON CONFLICT (id) DO NOTHING
        """), {"id": f"demo-{name.lower()}", "dataset": DATASET, "name": f"{name} study cell",
               "west": west, "east": east})
    for key, lon, lat in NODES:
        connection.execute(text("""
            INSERT INTO urban.road_nodes (id,dataset_id,geom)
            VALUES (:key,:dataset,ST_SetSRID(ST_MakePoint(:lon,:lat),4326)) ON CONFLICT (id) DO NOTHING
        """), {"key": f"demo-{key}", "dataset": DATASET, "lon": lon, "lat": lat})
    for edge, start, end in EDGES:
        connection.execute(text("""
            INSERT INTO urban.road_segments
                (id,dataset_id,from_node,to_node,name,geom,free_speed_kmh,capacity_vehicles_hour)
            SELECT :id,:dataset,a.id,b.id,:name,ST_MakeLine(a.geom,b.geom),35,600
            FROM urban.road_nodes a, urban.road_nodes b WHERE a.id=:start AND b.id=:end
            ON CONFLICT (id) DO NOTHING
        """), {"id": f"demo-{edge}", "dataset": DATASET, "start": f"demo-{start}",
               "end": f"demo-{end}", "name": f"Demo {edge} link"})


    seed_traffic(connection)
    seed_archive(connection)
    seed_network(connection)


if __name__ == "__main__":
    engine = database_engine()
    if engine is None:
        raise SystemExit("Configure the database before running the seed.")
    with engine.begin() as db:
        seed(db)
    engine.dispose()
