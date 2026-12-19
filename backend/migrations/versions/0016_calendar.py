"""Keep anonymous daily tab totals as raw events expire."""
from alembic import op

revision = "0016_calendar"
down_revision = "0015_engagement"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE accounts.visit_days (
        day date NOT NULL, tab text NOT NULL, demo boolean NOT NULL,
        visits bigint NOT NULL, PRIMARY KEY(day,tab,demo)
    );
    REVOKE ALL ON accounts.visit_days FROM PUBLIC;
    CREATE FUNCTION accounts.archive_visit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    BEGIN
        IF OLD.kind='view' AND OLD.created_at < now()-interval '90 days'
           AND (OLD.created_at AT TIME ZONE 'Asia/Kolkata')::date >= today-364 THEN
            INSERT INTO accounts.visit_days AS d VALUES (
                (OLD.created_at AT TIME ZONE 'Asia/Kolkata')::date,
                OLD.tab, OLD.user_id IS NULL, 1
            ) ON CONFLICT(day,tab,demo) DO UPDATE SET visits=d.visits+1;
        END IF;
        DELETE FROM accounts.visit_days WHERE day < today-364;
        RETURN OLD;
    END $$;
    REVOKE ALL ON FUNCTION accounts.archive_visit() FROM PUBLIC;
    CREATE TRIGGER archive_visit AFTER DELETE ON accounts.activity
        FOR EACH ROW EXECUTE FUNCTION accounts.archive_visit();

    CREATE FUNCTION accounts.visit_calendar(k text, demos boolean)
    RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path=pg_catalog,pg_temp AS $$
    DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    BEGIN
        IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
        RETURN (
            WITH counts AS (
                SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                       tab, count(*) AS visits
                FROM accounts.activity
                WHERE kind='view' AND (demos OR user_id IS NOT NULL)
                  AND created_at >= ((today-364)::timestamp AT TIME ZONE 'Asia/Kolkata')
                  AND created_at <= now()
                GROUP BY 1,2
                UNION ALL
                SELECT day,tab,visits FROM accounts.visit_days
                WHERE day >= today-364 AND (demos OR NOT demo)
            ), totals AS (
                SELECT day,tab,sum(visits) AS visits FROM counts GROUP BY day,tab
            )
            SELECT jsonb_build_object(
              'since',least(today,(SELECT min(day) FROM accounts.visit_days),
                  (SELECT (min(created_at) AT TIME ZONE 'Asia/Kolkata')::date FROM accounts.activity)),
              'days',coalesce(jsonb_agg(t ORDER BY day,tab),'[]')
            ) FROM totals t
        );
    END $$;
    REVOKE ALL ON FUNCTION accounts.visit_calendar(text,boolean) FROM PUBLIC;
    DO $$ BEGIN
        IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
            GRANT EXECUTE ON FUNCTION accounts.visit_calendar(text,boolean) TO urbantwin_reader;
        END IF;
    END $$;
    """)


def downgrade():
    op.execute("""
    DROP FUNCTION accounts.visit_calendar(text,boolean);
    DROP TRIGGER archive_visit ON accounts.activity;
    DROP FUNCTION accounts.archive_visit();
    DROP TABLE accounts.visit_days;
    """)
