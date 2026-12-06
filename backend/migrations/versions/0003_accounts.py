"""Account sessions, private settings and authentication throttling."""

from pathlib import Path

from alembic import op

revision = "0003_accounts"
down_revision = "0002_medallion"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(
        Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    )


def downgrade():
    op.execute("DROP SCHEMA accounts CASCADE")
    op.execute("ALTER TABLE urban.users DROP COLUMN demo_until")
