"""Run against the migrated, seeded test database with an owner connection."""
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.database import database_engine
from app.main import create_app
from app.seed import DATASET, seed

pytestmark = pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1",
    reason="Set URBANTWIN_SPATIAL_TESTS=1 with a migrated PostGIS test database",
)


@pytest.fixture
def db():
    engine = database_engine()
    assert engine is not None, "Database configuration required for spatial tests"
    with engine.connect() as connection:
        with connection.begin() as tx:
            yield connection
            tx.rollback()
    engine.dispose()


def test_schema_and_revision(db):
    tables = db.scalar(text("""
        SELECT count(*) FROM information_schema.tables
        WHERE table_schema='urban' AND table_type='BASE TABLE'
    """))
    assert tables == 24
    assert db.scalar(text("SELECT version_num FROM public.alembic_version")) == "0015_engagement"
    assert db.scalar(text("SELECT postgis_lib_version()")).startswith("3.")


def test_seed_replay_preserves_existing_state(db):
    db.execute(text("UPDATE urban.data_sources SET description='local edit' WHERE id='osm-roads'"))
    seed(db)
    seed(db)
    for table, count in [("zones", 2), ("road_nodes", 4), ("road_segments", 4)]:
        assert db.scalar(text(f"SELECT count(*) FROM urban.{table} WHERE dataset_id=:id"), {"id": DATASET}) == count
    assert db.scalar(text("SELECT description FROM urban.data_sources WHERE id='osm-roads'")) == "local edit"


def test_segments_connect_to_their_declared_endpoints(db):
    matching = db.scalar(text("""
        SELECT count(*) FROM urban.road_segments r
        JOIN urban.road_nodes a ON r.from_node=a.id JOIN urban.road_nodes b ON r.to_node=b.id
        WHERE r.dataset_id=:id AND ST_Equals(ST_StartPoint(r.geom),a.geom)
        AND ST_Equals(ST_EndPoint(r.geom),b.geom)
    """), {"id": DATASET})
    assert matching == 4


def test_zone_join_and_distance_conservation(db):
    counts = db.execute(text("""
        SELECT z.id,count(n.id) FROM urban.zones z LEFT JOIN urban.road_nodes n
        ON n.dataset_id=z.dataset_id AND ST_Covers(z.geom,n.geom)
        WHERE z.dataset_id=:id GROUP BY z.id ORDER BY z.id
    """), {"id": DATASET}).all()
    assert counts == [("demo-east", 2), ("demo-west", 2)]
    zone_rows = db.execute(text("""
        SELECT road_count,road_length_m FROM urban.zone_network WHERE dataset_id=:id
    """), {"id": DATASET}).all()
    assert len(zone_rows) == 2 and all(row.road_count == 3 for row in zone_rows)
    network_length = db.scalar(text("""
        SELECT sum(ST_Length(ST_Transform(geom,32643))) FROM urban.road_segments WHERE dataset_id=:id
    """), {"id": DATASET})
    assert 3000 < network_length < 5000
    assert sum(row.road_length_m for row in zone_rows) == pytest.approx(network_length, abs=0.05)


def test_spatial_query_can_use_gist_index(db):
    db.execute(text("SET LOCAL enable_seqscan=off"))
    plan = db.execute(text("""
        EXPLAIN SELECT id FROM urban.zones
        WHERE ST_Covers(geom, ST_SetSRID(ST_MakePoint(77.585,12.975),4326))
    """)).scalars().all()
    assert "zones_geom_gix" in "\n".join(plan)


@pytest.mark.parametrize("statement", [
    "UPDATE urban.road_segments SET from_node='missing' WHERE id='demo-west'",
    "UPDATE urban.road_segments SET capacity_vehicles_hour=-1 WHERE id='demo-west'",
    "UPDATE urban.road_nodes SET geom=ST_SetSRID(ST_MakePoint(181,13),4326) WHERE id='demo-west-a'",
])
def test_invalid_writes_are_rejected(db, statement):
    with pytest.raises(IntegrityError), db.begin_nested():
        db.execute(text(statement))


def test_api_reads_database(db):
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/health").json()["spatial_database_configured"]
        probe = client.get("/api/v1/ready")
        assert probe.status_code == 200 and probe.json() == {"status": "ready"}
        zones = client.get("/api/v1/zones")
        assert zones.status_code == 200
        rows = [z for z in zones.json() if z["dataset_id"] == DATASET]
        assert [z["provenance"] for z in rows] == ["synthetic", "synthetic"]
        assert all(z["road_length_m"] > 0 for z in rows)
        sources = client.get("/api/v1/sources?category=weather")
        assert [s["id"] for s in sources.json()] == ["open-meteo-weather"]


def test_reader_permissions(db):
    assert db.scalar(text("SELECT has_table_privilege('urbantwin_reader','urban.zone_network','SELECT')"))
    for table, privilege in [("zones","INSERT"), ("data_sources","UPDATE"), ("users","SELECT")]:
        assert not db.scalar(text("SELECT has_table_privilege('urbantwin_reader',:table,:privilege)"),
                             {"table": f"urban.{table}", "privilege": privilege})
