"""Private travel preferences and owner controls."""
from alembic import op

revision = "0013_travel"
down_revision = "0012_activity"
branch_labels = depends_on = None


def tabs(extra=""):
    op.execute("ALTER TABLE accounts.activity DROP CONSTRAINT activity_tab_check")
    op.execute(f"""ALTER TABLE accounts.activity ADD CONSTRAINT activity_tab_check
      CHECK(tab IN ('overview','map','metro','metro-guide','traffic','environment','sensors',
        'simulations','copilot','predictions','pipeline','reports','settings'{extra}))""")


def upgrade():
    tabs(",'emergency','language','saved'")
    op.execute("""
    CREATE TABLE accounts.travel(
      user_id bigint PRIMARY KEY REFERENCES urban.users ON DELETE CASCADE,
      prefs jsonb NOT NULL
    );
    CREATE FUNCTION accounts.travel_data(k text, value jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    DECLARE uid bigint;
    BEGIN
      SELECT user_id INTO uid FROM accounts.sessions WHERE token_hash=k AND expires_at>now();
      IF uid IS NULL THEN RETURN NULL; END IF;
      IF value IS NOT NULL THEN
        INSERT INTO accounts.travel VALUES(uid,value)
        ON CONFLICT(user_id) DO UPDATE SET prefs=excluded.prefs;
      END IF;
      RETURN coalesce((SELECT prefs FROM accounts.travel WHERE user_id=uid),'{}');
    END $$;
    CREATE FUNCTION accounts.operations(k text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
      RETURN jsonb_build_object(
        'active',(SELECT count(DISTINCT user_id) FROM accounts.activity
          WHERE created_at>now()-interval '5 minutes'),
        'sessions',(SELECT coalesce(jsonb_agg(t),'[]') FROM (
          SELECT u.id,u.email,count(*) AS total,max(s.issued_at) AS latest,
            bool_or(s.token_hash=k) AS own
          FROM accounts.sessions s JOIN urban.users u ON u.id=s.user_id
          WHERE expires_at>now() AND u.demo_until IS NULL GROUP BY u.id ORDER BY latest DESC) t),
        'tables',(SELECT jsonb_agg(t) FROM (
          SELECT schemaname||'.'||relname AS name,n_live_tup AS estimate,
            pg_size_pretty(pg_total_relation_size(relid)) AS size
          FROM pg_stat_user_tables WHERE schemaname IN ('urban','bronze','silver','gold','environment','citymap')
          AND relname NOT IN ('users','user_preferences','reports','simulations')
          ORDER BY pg_total_relation_size(relid) DESC) t),
        'size',pg_size_pretty(pg_database_size(current_database())),
        'revision',(SELECT version_num FROM public.alembic_version));
    END $$;
    CREATE FUNCTION accounts.end_sessions(k text, target bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    DECLARE changed integer;
    BEGIN
      IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
      DELETE FROM accounts.sessions WHERE user_id=target AND token_hash<>k;
      GET DIAGNOSTICS changed=ROW_COUNT;
      RETURN changed;
    END $$;
    REVOKE ALL ON FUNCTION accounts.travel_data(text,jsonb),accounts.operations(text),
       accounts.end_sessions(text,bigint) FROM PUBLIC;
    DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
       GRANT EXECUTE ON FUNCTION accounts.travel_data(text,jsonb),accounts.operations(text),
       accounts.end_sessions(text,bigint) TO urbantwin_reader;
    END IF; END $$;
    """)


def downgrade():
    op.execute("DROP FUNCTION accounts.travel_data(text,jsonb),accounts.operations(text),accounts.end_sessions(text,bigint)")
    op.execute("DROP TABLE accounts.travel")
    op.execute("DELETE FROM accounts.activity WHERE tab IN ('emergency','saved','language')")
    tabs()
