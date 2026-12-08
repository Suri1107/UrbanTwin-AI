"""Store versioned, offline traffic forecasting results."""

from alembic import op

revision = "0008_forecasts"
down_revision = "0007_virtual_sensors"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE SCHEMA forecast""")
    op.execute("""CREATE TABLE forecast.artifacts (
        model_id text PRIMARY KEY REFERENCES urban.model_registry,
        tree jsonb NOT NULL, report jsonb NOT NULL)""")
    op.execute("""CREATE TABLE forecast.corridors (
        model_id text REFERENCES forecast.artifacts, road_id text REFERENCES urban.road_segments,
        result jsonb NOT NULL, PRIMARY KEY(model_id,road_id))""")
    op.execute(
        "CREATE VIEW forecast.runs AS SELECT id,model_name,trained_at FROM urban.model_registry"
    )
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA forecast TO urbantwin_reader;
        GRANT SELECT ON forecast.artifacts, forecast.corridors, forecast.runs TO urbantwin_reader;
        END IF; END $$""")


def downgrade():
    op.execute(
        "DELETE FROM urban.traffic_predictions WHERE model_id IN (SELECT model_id FROM forecast.artifacts)"
    )
    op.execute("DELETE FROM forecast.corridors")
    op.execute("ALTER TABLE forecast.artifacts DROP CONSTRAINT artifacts_model_id_fkey")
    op.execute(
        "DELETE FROM urban.model_registry WHERE id IN (SELECT model_id FROM forecast.artifacts)"
    )
    op.execute("DROP SCHEMA forecast CASCADE")
