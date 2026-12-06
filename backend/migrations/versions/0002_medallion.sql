CREATE SCHEMA bronze;
CREATE SCHEMA silver;
CREATE SCHEMA gold;

CREATE TABLE bronze.downloads (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id text NOT NULL REFERENCES urban.data_sources,
    request_url text NOT NULL, fetched_at timestamptz NOT NULL, requested_day date NOT NULL,
    sha256 text NOT NULL CHECK (length(sha256)=64), body bytea NOT NULL,
    UNIQUE(source_id, request_url, fetched_at, sha256)
);
ALTER TABLE urban.pipeline_runs
    ADD COLUMN download_id bigint REFERENCES bronze.downloads,
    ADD COLUMN rejected integer NOT NULL DEFAULT 0,
    ADD COLUMN duplicates integer NOT NULL DEFAULT 0,
    ADD COLUMN mode text NOT NULL DEFAULT 'operator',
    ADD COLUMN error_message text;
CREATE TABLE bronze.quarantine (
    run_id bigint NOT NULL REFERENCES urban.pipeline_runs, raw_index integer NOT NULL,
    reason text NOT NULL, PRIMARY KEY(run_id,raw_index)
);
ALTER TABLE urban.weather_observations ADD COLUMN ingest_run_id bigint REFERENCES urban.pipeline_runs,
    ADD COLUMN raw_index integer CHECK (raw_index >= 0);
ALTER TABLE urban.air_observations ADD COLUMN ingest_run_id bigint REFERENCES urban.pipeline_runs,
    ADD COLUMN raw_index integer CHECK (raw_index >= 0);

CREATE VIEW silver.hourly_values AS
SELECT s.source_id,s.zone_id,z.name AS zone_name,s.observed_at,s.value,s.unit,s.metric,
       s.ingest_run_id AS run_id,s.raw_index,r.download_id,s.origin::text AS provenance
FROM (
    SELECT source_id, zone_id, observed_at, temperature_c::numeric AS value, '°C' AS unit,
           'Mean temperature' AS metric, ingest_run_id, raw_index, origin FROM urban.weather_observations
    UNION ALL
    SELECT source_id, zone_id, observed_at, pm25_ug_m3::numeric, 'µg/m³',
           'Mean PM2.5', ingest_run_id, raw_index, origin FROM urban.air_observations
) s JOIN urban.pipeline_runs r ON r.id=s.ingest_run_id JOIN urban.zones z ON z.id=s.zone_id;

CREATE VIEW gold.daily_means AS
SELECT source_id,zone_id,zone_name,(observed_at AT TIME ZONE 'UTC')::date AS day,
       metric,unit,provenance,avg(value) AS mean_value,sum(value) AS total,count(*)::integer AS hours
FROM silver.hourly_values
GROUP BY source_id,zone_id,zone_name,(observed_at AT TIME ZONE 'UTC')::date,metric,unit,provenance;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA gold,silver,bronze TO urbantwin_reader;
        GRANT SELECT ON gold.daily_means,silver.hourly_values,bronze.downloads,bronze.quarantine,
                        urban.pipeline_runs,urban.quality_results TO urbantwin_reader;
    END IF;
END $$;
