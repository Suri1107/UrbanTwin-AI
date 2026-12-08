"""Persist the virtual sensor simulation clock and resumable event frames."""

from pathlib import Path

from alembic import op

revision = "0007_virtual_sensors"
down_revision = "0006_environment"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(
        Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    )


def downgrade():
    # Remove this scenario's child rows before discarding its registry.
    for table in ("sensor_alerts", "sensor_readings"):
        op.execute(
            f"DELETE FROM urban.{table} WHERE sensor_id IN (SELECT sensor_id FROM iot.devices)"
        )
    op.execute("ALTER TABLE iot.devices DROP CONSTRAINT devices_sensor_id_fkey")
    op.execute(
        "DELETE FROM urban.sensors WHERE id IN (SELECT sensor_id FROM iot.devices)"
    )
    op.execute("DROP SCHEMA iot CASCADE")
    op.execute("DROP INDEX urban.sensor_alert_lookup")
