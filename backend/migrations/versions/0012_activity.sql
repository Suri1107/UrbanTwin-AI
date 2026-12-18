-- Provision separately, by verified ID. Never promote the first signup.
CREATE TABLE accounts.owner (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    user_id bigint UNIQUE NOT NULL REFERENCES urban.users ON DELETE CASCADE,
    granted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE accounts.sessions ADD COLUMN issued_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE accounts.activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint REFERENCES urban.users ON DELETE CASCADE, -- NULL for anonymous demos
    created_at timestamptz NOT NULL DEFAULT now(),
    kind text NOT NULL CHECK (kind IN ('signup','signin','signout','demo','view','metro_trip',
        'guide_place','preferences','route','simulation','question','report','export')),
    tab text CHECK (tab IN ('overview','map','metro','metro-guide','traffic','environment','sensors',
        'simulations','copilot','predictions','pipeline','reports','settings')),
    CHECK ((kind='view') = (tab IS NOT NULL))
);
CREATE INDEX activity_recent ON accounts.activity(created_at DESC);
CREATE INDEX activity_member ON accounts.activity(user_id,created_at DESC);
REVOKE ALL ON accounts.owner, accounts.activity FROM PUBLIC;

CREATE FUNCTION accounts.is_owner(p_token text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM accounts.sessions s JOIN accounts.owner o USING(user_id)
        JOIN urban.users u ON u.id=o.user_id
        WHERE s.token_hash=p_token AND s.expires_at>now() AND s.issued_at>=o.granted_at
          AND u.demo_until IS NULL
    )
$$;

CREATE FUNCTION accounts.record_event(p_token text, p_kind text, p_tab text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    INSERT INTO accounts.activity(user_id,kind,tab)
    SELECT CASE WHEN u.demo_until IS NULL THEN u.id END,p_kind,p_tab
    FROM accounts.sessions s JOIN urban.users u ON u.id=s.user_id
    WHERE s.token_hash=p_token AND s.expires_at>now()
      AND (u.demo_until IS NULL OR u.demo_until>now());
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM accounts.activity WHERE id IN (
        SELECT id FROM accounts.activity WHERE created_at<now()-interval '90 days' LIMIT 500
    );
    RETURN true;
END $$;

CREATE FUNCTION accounts.owner_overview(p_token text, p_days integer, p_demos boolean,
    p_member bigint, p_accounts integer, p_events integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
    IF NOT accounts.is_owner(p_token) OR p_days NOT IN (7,30,90) THEN RETURN NULL; END IF;
    RETURN (
        WITH events AS MATERIALIZED (
            SELECT id,user_id,kind,tab,created_at,(created_at AT TIME ZONE 'Asia/Kolkata')::date AS day
            FROM accounts.activity
            WHERE created_at >= ((today - (p_days-1))::timestamp AT TIME ZONE 'Asia/Kolkata')
              AND (p_demos OR user_id IS NOT NULL)
        ), daily AS (
            SELECT day,count(*) FILTER (WHERE kind='view') AS visits,
                count(*) FILTER (WHERE kind='signin') AS logins,
                count(DISTINCT user_id) AS active FROM events GROUP BY day
        ), members AS (
            SELECT user_id,count(*) FILTER (WHERE kind='view') AS visits,
                max(created_at) FILTER (WHERE kind='signin') AS last_login,
                max(created_at) AS last_seen FROM events GROUP BY user_id
        ), history AS (
            SELECT * FROM events WHERE p_member IS NULL OR user_id=p_member
        )
        SELECT jsonb_build_object(
            'as_of',now(),
            'registered',(SELECT count(*) FROM urban.users WHERE demo_until IS NULL),
            'active',(SELECT count(*) FROM members WHERE user_id IS NOT NULL),
            'visits',(SELECT count(*) FROM events WHERE kind='view'),
            'logins',(SELECT count(*) FROM events WHERE kind='signin'),
            'tabs',(SELECT coalesce(jsonb_agg(t ORDER BY total DESC,tab),'[]') FROM (
                SELECT tab,count(*) AS total FROM events WHERE kind='view' GROUP BY tab) t),
            'actions',(SELECT coalesce(jsonb_agg(t ORDER BY total DESC,kind),'[]') FROM (
                SELECT kind,count(*) AS total FROM events WHERE kind<>'view' GROUP BY kind) t),
            'daily',(SELECT jsonb_agg(t ORDER BY day) FROM (
                SELECT day,coalesce(visits,0) AS visits,coalesce(logins,0) AS logins,
                    coalesce(active,0) AS active
                FROM (SELECT today-i AS day FROM generate_series(0,p_days-1) i) d
                LEFT JOIN daily USING(day)) t),
            'accounts',(SELECT coalesce(jsonb_agg(t ORDER BY id DESC),'[]') FROM (
                SELECT u.id,u.display_name,u.email,u.created_at,o.user_id IS NOT NULL AS admin,
                    coalesce(m.visits,0) AS visits,m.last_login,m.last_seen
                FROM urban.users u LEFT JOIN accounts.owner o ON o.user_id=u.id
                LEFT JOIN members m ON m.user_id=u.id WHERE u.demo_until IS NULL
                ORDER BY u.id DESC LIMIT 25 OFFSET p_accounts) t),
            'event_count',(SELECT count(*) FROM history),
            'events',(SELECT coalesce(jsonb_agg(t ORDER BY created_at DESC,id DESC),'[]') FROM (
                SELECT h.id,h.user_id,u.email,h.kind,h.tab,h.created_at
                FROM history h LEFT JOIN urban.users u ON u.id=h.user_id
                ORDER BY h.created_at DESC,h.id DESC LIMIT 25 OFFSET p_events) t)
        )
    );
END $$;

REVOKE ALL ON FUNCTION accounts.is_owner(text), accounts.record_event(text,text,text),
    accounts.owner_overview(text,integer,boolean,bigint,integer,integer) FROM PUBLIC;
DO $$ BEGIN
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        REVOKE ALL ON accounts.owner, accounts.activity FROM urbantwin_reader;
        GRANT EXECUTE ON FUNCTION accounts.is_owner(text), accounts.record_event(text,text,text),
            accounts.owner_overview(text,integer,boolean,bigint,integer,integer) TO urbantwin_reader;
    END IF;
END $$;
