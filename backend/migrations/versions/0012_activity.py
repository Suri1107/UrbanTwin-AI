"""Single owner and privacy-limited workspace activity."""

from pathlib import Path

from alembic import op

revision = "0012_activity"
down_revision = "0011_reports"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(
        Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    )


def downgrade():
    op.execute("""DROP FUNCTION accounts.owner_overview(text,integer,boolean,bigint,integer,integer),
        accounts.record_event(text,text,text), accounts.is_owner(text)""")
    op.execute("DROP TABLE accounts.activity, accounts.owner")
    op.execute("ALTER TABLE accounts.sessions DROP COLUMN issued_at")
