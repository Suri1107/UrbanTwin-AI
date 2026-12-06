CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE SCHEMA accounts;
ALTER TABLE urban.users ADD COLUMN demo_until timestamptz;
CREATE TABLE accounts.sessions (
    token_hash text PRIMARY KEY CHECK (length(token_hash)=64),
    user_id bigint NOT NULL REFERENCES urban.users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON accounts.sessions(expires_at);
CREATE INDEX demo_expiry ON urban.users(demo_until) WHERE demo_until IS NOT NULL;
CREATE TABLE accounts.attempts (
    bucket text PRIMARY KEY, expires_at timestamptz NOT NULL, hits integer NOT NULL
);
CREATE INDEX attempts_expiry ON accounts.attempts(expires_at);

-- Only these parameterised operations are callable by the web login.
CREATE FUNCTION accounts.attempt(p_bucket text, p_limit integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE count_now integer;
BEGIN
    DELETE FROM accounts.attempts WHERE expires_at <= now();
    INSERT INTO accounts.attempts AS a VALUES (p_bucket, now()+interval '10 minutes', 1)
    ON CONFLICT (bucket) DO UPDATE SET hits=a.hits+1
    RETURNING hits INTO count_now;
    RETURN count_now <= p_limit;
END $$;

CREATE FUNCTION accounts.enrol(p_email text,p_password text,p_name text,p_token text,p_demo boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE uid bigint; deadline timestamptz := now() + interval '1 day';
BEGIN
    DELETE FROM urban.users WHERE demo_until <= now();
    DELETE FROM accounts.sessions WHERE expires_at <= now();
    INSERT INTO urban.users(email,password_hash,display_name,demo_until)
    VALUES(lower(p_email),public.crypt(p_password,public.gen_salt('bf',12)),p_name,
           CASE WHEN p_demo THEN deadline END)
    ON CONFLICT DO NOTHING RETURNING id INTO uid;
    IF uid IS NULL THEN RETURN false; END IF;
    INSERT INTO accounts.sessions VALUES (p_token,uid,deadline);
    RETURN true;
END $$;

CREATE FUNCTION accounts.sign_in(p_email text,p_password text,p_token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE uid bigint; stored text; checked text;
BEGIN
    SELECT id,password_hash INTO uid,stored FROM urban.users
    WHERE lower(email)=lower(p_email) AND demo_until IS NULL;
    checked := public.crypt(p_password,coalesce(stored,public.gen_salt('bf',12)));
    IF uid IS NULL OR checked IS DISTINCT FROM stored THEN RETURN false; END IF;
    DELETE FROM accounts.sessions WHERE expires_at <= now();
    INSERT INTO accounts.sessions VALUES (p_token,uid,now()+interval '1 day');
    RETURN true;
END $$;

CREATE FUNCTION accounts.profile(p_token text)
RETURNS TABLE(display_name text, demo boolean, settings jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT u.display_name, u.demo_until IS NOT NULL, coalesce(p.settings,'{}'::jsonb)
    FROM accounts.sessions s JOIN urban.users u ON u.id=s.user_id
    LEFT JOIN urban.user_preferences p ON p.user_id=u.id
    WHERE s.token_hash=p_token AND s.expires_at>now()
$$;

CREATE FUNCTION accounts.save_profile(p_token text,p_name text,p_settings jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE uid bigint;
BEGIN
    SELECT user_id INTO uid FROM accounts.sessions
    WHERE token_hash=p_token AND expires_at>now() FOR UPDATE;
    IF uid IS NULL THEN RETURN false; END IF;
    UPDATE urban.users SET display_name=p_name WHERE id=uid;
    INSERT INTO urban.user_preferences AS p VALUES(uid,p_settings)
    ON CONFLICT(user_id) DO UPDATE SET settings=p.settings || excluded.settings;
    RETURN true;
END $$;

CREATE FUNCTION accounts.sign_out(p_token text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM accounts.sessions WHERE token_hash=p_token
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA accounts FROM PUBLIC;
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA accounts TO urbantwin_reader;
        GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA accounts TO urbantwin_reader;
    END IF;
END $$;
