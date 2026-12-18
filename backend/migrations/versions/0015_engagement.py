"""Owner-only visit timing and repeat-day aggregates."""
from alembic import op

revision = "0015_engagement"
down_revision = "0014_planner"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE FUNCTION accounts.engagement(k text, days integer, demos boolean)
    RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path=pg_catalog,pg_temp AS $$
    DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    BEGIN
        IF NOT accounts.is_owner(k) OR days IS NULL OR days NOT IN (7,30,90)
            THEN RETURN NULL; END IF;
        RETURN (
            WITH views AS MATERIALIZED (
                SELECT tab, user_id, created_at AT TIME ZONE 'Asia/Kolkata' AS local_time
                FROM accounts.activity
                WHERE kind='view' AND (demos OR user_id IS NOT NULL)
                  AND created_at >= ((today - (days-1))::timestamp AT TIME ZONE 'Asia/Kolkata')
                  AND created_at <= now()
            ), visitors AS (
                SELECT tab,user_id,count(DISTINCT local_time::date) AS active_days
                FROM views WHERE user_id IS NOT NULL
                GROUP BY GROUPING SETS ((tab,user_id),(user_id))
            ), audience AS (
                SELECT coalesce(tab,'all') AS scope, count(*) AS people,
                       count(*) FILTER (WHERE active_days>1) AS returning_count
                FROM visitors GROUP BY tab
            ), cells AS (
                SELECT tab,extract(isodow FROM local_time)::int AS weekday,
                       extract(hour FROM local_time)::int AS hour,count(*) AS visits
                FROM views GROUP BY 1,2,3
            )
            SELECT jsonb_build_object(
              'audience',coalesce((SELECT jsonb_agg(a ORDER BY scope) FROM audience a),'[]'),
              'cells',coalesce((SELECT jsonb_agg(c ORDER BY tab,weekday,hour) FROM cells c),'[]')
            )
        );
    END $$;
    REVOKE ALL ON FUNCTION accounts.engagement(text,integer,boolean) FROM PUBLIC;
    DO $$ BEGIN
        IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
            GRANT EXECUTE ON FUNCTION accounts.engagement(text,integer,boolean) TO urbantwin_reader;
        END IF;
    END $$;
    """)


def downgrade():
    op.execute("DROP FUNCTION accounts.engagement(text,integer,boolean)")
