"""Route alerts, owner analytics and aggregate reporting."""
from alembic import op

revision = "0017_hub"
down_revision = "0016_calendar"
branch_labels = depends_on = None


def tabs(extra):
    op.execute("ALTER TABLE accounts.activity DROP CONSTRAINT activity_tab_check")
    op.execute(f"""ALTER TABLE accounts.activity ADD CONSTRAINT activity_tab_check
      CHECK(tab IN ('overview','map','metro','metro-guide','traffic','environment','sensors',
        'simulations','copilot','predictions','pipeline','reports','settings','emergency',
        'saved','language','planner'{extra}))""")


def upgrade():
    tabs(",'alerts','offline'")
    op.execute("""
    CREATE TABLE accounts.alert_contact(
      user_id bigint PRIMARY KEY REFERENCES urban.users ON DELETE CASCADE,
      phone text NOT NULL CHECK(phone ~ '^[+]91[6-9][0-9]{9}$'),
      consent_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE accounts.line_notice(
      line text PRIMARY KEY, message text NOT NULL, expires timestamptz NOT NULL);
    CREATE TABLE accounts.call_meter(
      day date, provider text, calls bigint NOT NULL, PRIMARY KEY(day,provider));
    CREATE TABLE accounts.day_report(
      day date PRIMARY KEY, bytes bigint, visits bigint, runs bigint, rejected bigint,
      rows_read bigint, generated timestamptz);
    REVOKE ALL ON accounts.alert_contact,accounts.line_notice,accounts.call_meter,accounts.day_report FROM PUBLIC;
    CREATE FUNCTION accounts.contact(k text, phone_in text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    DECLARE uid bigint;
    BEGIN
      SELECT s.user_id INTO uid FROM accounts.sessions s JOIN urban.users u ON u.id=s.user_id
      WHERE s.token_hash=k AND s.expires_at>now() AND u.demo_until IS NULL;
      IF uid IS NULL THEN RETURN NULL; END IF;
      IF phone_in='' THEN DELETE FROM accounts.alert_contact WHERE user_id=uid;
      ELSIF phone_in IS NOT NULL THEN
        INSERT INTO accounts.alert_contact VALUES(uid,phone_in,now())
        ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,consent_at=now();
      END IF;
      RETURN coalesce((SELECT right(phone,4) FROM accounts.alert_contact WHERE user_id=uid),'');
    END $$;
    CREATE FUNCTION accounts.notices(k text, target text, msg text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF NOT EXISTS(SELECT FROM accounts.sessions WHERE token_hash=k AND expires_at>now()) THEN RETURN NULL; END IF;
      IF target IS NOT NULL THEN
        IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
        IF msg='' THEN DELETE FROM accounts.line_notice WHERE line=target;
        ELSE INSERT INTO accounts.line_notice VALUES(target,msg,now()+interval '2 hours')
          ON CONFLICT(line) DO UPDATE SET message=excluded.message,expires=excluded.expires;
        END IF;
      END IF;
      RETURN (SELECT coalesce(jsonb_agg(n),'[]') FROM accounts.line_notice n WHERE expires>now());
    END $$;
    CREATE FUNCTION accounts.meter(p text) RETURNS void
    LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      INSERT INTO accounts.call_meter AS c VALUES ((now() AT TIME ZONE 'UTC')::date,p,1)
      ON CONFLICT(day,provider) DO UPDATE SET calls=c.calls+1
    $$;
    CREATE FUNCTION accounts.roll_report() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    BEGIN
      INSERT INTO accounts.day_report
      SELECT d,CASE WHEN d=today THEN pg_database_size(current_database()) END,
        (SELECT count(*) FROM accounts.activity WHERE kind='view' AND user_id IS NOT NULL
          AND (created_at AT TIME ZONE 'Asia/Kolkata')::date=d),
        count(r.id),coalesce(sum(r.rejected),0),coalesce(sum(r.records_read),0),now()
      FROM (SELECT today-i AS d FROM generate_series(0,62) i) dates
      LEFT JOIN urban.pipeline_runs r ON (r.started_at AT TIME ZONE 'Asia/Kolkata')::date=d
      WHERE d>=least(today,(SELECT min((created_at AT TIME ZONE 'Asia/Kolkata')::date) FROM accounts.activity))
      GROUP BY d
      ON CONFLICT(day) DO UPDATE SET bytes=coalesce(excluded.bytes,accounts.day_report.bytes),
        visits=excluded.visits,runs=excluded.runs,rejected=excluded.rejected,
        rows_read=excluded.rows_read,generated=now();
      DELETE FROM accounts.day_report WHERE day<today-365;
    END $$;
    CREATE FUNCTION accounts.hub(k text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
      RETURN jsonb_build_object(
        'reports',(SELECT coalesce(jsonb_agg(r ORDER BY day DESC),'[]') FROM accounts.day_report r),
        'usage',(SELECT coalesce(jsonb_agg(c),'[]') FROM accounts.call_meter c
          WHERE day>=date_trunc('month',now() AT TIME ZONE 'UTC')::date),
        'sizes',(SELECT jsonb_agg(t ORDER BY bytes DESC) FROM (
          SELECT schemaname AS name,sum(pg_total_relation_size(relid)) AS bytes,sum(n_live_tup) AS rows
          FROM pg_stat_user_tables WHERE schemaname IN ('urban','bronze','silver','gold','environment','citymap','iot')
          GROUP BY schemaname) t),
        'stages',jsonb_build_array((SELECT count(*) FROM bronze.downloads),
          (SELECT count(*) FROM silver.hourly_values),(SELECT count(*) FROM gold.daily_means)),
        'paths',(SELECT coalesce(jsonb_agg(t),'[]') FROM (
          SELECT prior,tab,count(*) AS total FROM (
            SELECT tab,created_at,lag(tab) OVER w AS prior,lag(created_at) OVER w AS previous
            FROM accounts.activity WHERE kind='view' AND user_id IS NOT NULL AND created_at>=now()-interval '30 days'
            WINDOW w AS (PARTITION BY user_id ORDER BY created_at,id)
          ) flow WHERE prior<>tab AND created_at-previous<=interval '30 minutes'
          GROUP BY 1,2 ORDER BY 3 DESC,1,2 LIMIT 12) t));
    END $$;
    REVOKE ALL ON FUNCTION accounts.contact(text,text),accounts.notices(text,text,text),
      accounts.hub(text),accounts.meter(text),accounts.roll_report() FROM PUBLIC;
    DO $$ BEGIN
      IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT EXECUTE ON FUNCTION accounts.contact(text,text),accounts.notices(text,text,text),
          accounts.hub(text),accounts.meter(text),accounts.roll_report() TO urbantwin_reader;
      END IF;
    END $$;
    SELECT accounts.roll_report();
    """)


def downgrade():
    op.execute("""DROP FUNCTION accounts.contact(text,text),accounts.notices(text,text,text),
        accounts.hub(text),accounts.meter(text),accounts.roll_report();
        DROP TABLE accounts.alert_contact,accounts.line_notice,accounts.call_meter,accounts.day_report;
        UPDATE accounts.activity SET tab='settings' WHERE tab IN ('alerts','offline')""")
    tabs("")
