"""Account-owned, replayable corridor simulations."""

from pathlib import Path

from alembic import op

revision = "0009_simulation"
down_revision = "0008_forecasts"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().exec_driver_sql(
        Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    )


def downgrade():
    op.execute(
        "DROP FUNCTION accounts.save_simulation(text,jsonb),accounts.sim_history(text),accounts.sim_result(text,bigint)"
    )
    for table, column, parent in [
        ("simulation_results", "execution_id", "simulation_executions"),
        ("simulation_executions", "scenario_id", "simulation_scenarios"),
        ("simulation_scenarios", "user_id", "users"),
    ]:
        op.execute(
            f"ALTER TABLE urban.{table} DROP CONSTRAINT {table}_{column}_fkey, ADD FOREIGN KEY({column}) REFERENCES urban.{parent}"
        )
