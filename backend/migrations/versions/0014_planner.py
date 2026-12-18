"""Count planner visits without storing destinations."""
from alembic import op

revision = "0014_planner"
down_revision = "0013_travel"
branch_labels = depends_on = None


def tabs(extra):
    op.execute("ALTER TABLE accounts.activity DROP CONSTRAINT activity_tab_check")
    op.execute(f"""ALTER TABLE accounts.activity ADD CONSTRAINT activity_tab_check
      CHECK(tab IN ('overview','map','metro','metro-guide','traffic','environment','sensors',
        'simulations','copilot','predictions','pipeline','reports','settings','emergency',
        'saved','language'{extra}))""")


def upgrade():
    tabs(",'planner'")


def downgrade():
    op.execute("UPDATE accounts.activity SET tab='metro' WHERE tab='planner'")
    tabs("")
