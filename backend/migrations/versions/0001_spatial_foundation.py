"""Bengaluru spatial and relational foundation."""
from pathlib import Path

from alembic import op

revision = "0001_spatial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    ddl = Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    op.get_bind().exec_driver_sql(ddl)


def downgrade():
    # Keep the shared PostGIS extension and unrelated objects intact.
    op.execute("DROP VIEW urban.zone_network")
    for table in (
        "activity_logs", "reports", "city_alerts", "simulation_results",
        "simulation_executions", "simulation_scenarios", "traffic_predictions",
        "model_registry", "quality_results", "pipeline_runs", "flood_assessments",
        "sensor_alerts", "sensor_readings", "sensors", "traffic_observations",
        "air_observations", "weather_observations", "road_segments", "road_nodes",
        "zones", "spatial_datasets", "data_sources", "user_preferences", "users",
    ):
        op.execute(f"DROP TABLE urban.{table}")
    op.execute("DROP TYPE urban.origin_kind")
    op.execute("DROP SCHEMA urban")
