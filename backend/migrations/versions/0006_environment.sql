CREATE SCHEMA environment;
CREATE TABLE environment.downloads (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feed text NOT NULL CHECK (feed IN ('weather','air')),
    source_id text NOT NULL REFERENCES urban.data_sources,
    fetched_at timestamptz NOT NULL, url text NOT NULL, sha256 text NOT NULL CHECK(length(sha256)=64),
    body bytea NOT NULL, locations jsonb NOT NULL, UNIQUE(feed,fetched_at,sha256)
);
CREATE INDEX environment_edition_idx ON environment.downloads(feed,fetched_at DESC,id DESC);
CREATE TABLE environment.refresh (
    feed text PRIMARY KEY CHECK(feed IN ('weather','air')), attempted_at timestamptz NOT NULL, ok boolean NOT NULL
);
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA environment TO urbantwin_reader;
        GRANT SELECT ON environment.downloads, environment.refresh TO urbantwin_reader;
    END IF;
END $$;
