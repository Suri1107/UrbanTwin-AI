"""Retained provider downloads, validated hourly records and traceable daily means."""

from pathlib import Path

from alembic import op

revision = "0002_medallion"
down_revision = "0001_spatial"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    op.execute("DROP VIEW gold.daily_means, silver.hourly_values")
    op.execute("DROP TABLE bronze.quarantine")
    for table in ("weather_observations", "air_observations"):
        op.execute(f"ALTER TABLE urban.{table} DROP COLUMN ingest_run_id, DROP COLUMN raw_index")
    op.execute(
        "ALTER TABLE urban.pipeline_runs DROP COLUMN download_id, DROP COLUMN rejected, "
        "DROP COLUMN duplicates, DROP COLUMN mode, DROP COLUMN error_message"
    )
    op.execute("DROP TABLE bronze.downloads")
    for schema in ("bronze", "silver", "gold"):
        op.execute(f"DROP SCHEMA {schema}")
