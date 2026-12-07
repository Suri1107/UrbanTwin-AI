"""Persist traffic scenario provenance and expose bounded read models."""

from pathlib import Path
from alembic import op

revision = "0005_traffic"
down_revision = "0004_city_map"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(
        Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    )


def downgrade():
    op.execute("DROP SCHEMA traffic CASCADE")
