CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA urban;
SET LOCAL search_path TO urban, public;
CREATE TYPE origin_kind AS ENUM ('observed', 'historical', 'modelled', 'synthetic', 'experimental', 'simulated');

CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL CHECK (length(trim(email)) > 0),
    password_hash text NOT NULL,
    display_name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));
CREATE TABLE user_preferences (
    user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    settings jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(settings) = 'object')
);
CREATE TABLE data_sources (
    id text PRIMARY KEY, name text NOT NULL, provider text NOT NULL,
    category text NOT NULL, provenance text NOT NULL, license text NOT NULL,
    source_url text NOT NULL, coverage text NOT NULL, planned_frequency text NOT NULL,
    description text NOT NULL, ingestion_status text NOT NULL DEFAULT 'planned',
    last_ingested_at timestamptz
);
CREATE TABLE spatial_datasets (
    id text PRIMARY KEY, label text NOT NULL, origin origin_kind NOT NULL,
    source_id text REFERENCES data_sources, version text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE zones (
    id text PRIMARY KEY, dataset_id text NOT NULL REFERENCES spatial_datasets,
    name text NOT NULL, geom geometry(Polygon,4326) NOT NULL,
    CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)
           AND ST_CoveredBy(geom, ST_MakeEnvelope(-180,-90,180,90,4326)))
);
CREATE INDEX zones_geom_gix ON zones USING gist (geom);
CREATE TABLE road_nodes (
    id text PRIMARY KEY, dataset_id text NOT NULL REFERENCES spatial_datasets,
    geom geometry(Point,4326) NOT NULL, UNIQUE(dataset_id, id),
    CHECK (NOT ST_IsEmpty(geom) AND ST_X(geom) BETWEEN -180 AND 180 AND ST_Y(geom) BETWEEN -90 AND 90)
);
CREATE INDEX road_nodes_geom_gix ON road_nodes USING gist (geom);
CREATE TABLE road_segments (
    id text PRIMARY KEY, dataset_id text NOT NULL REFERENCES spatial_datasets,
    from_node text NOT NULL, to_node text NOT NULL, name text NOT NULL,
    geom geometry(LineString,4326) NOT NULL, free_speed_kmh real CHECK (free_speed_kmh > 0),
    capacity_vehicles_hour integer CHECK (capacity_vehicles_hour > 0),
    FOREIGN KEY (dataset_id, from_node) REFERENCES road_nodes(dataset_id, id),
    FOREIGN KEY (dataset_id, to_node) REFERENCES road_nodes(dataset_id, id),
    CHECK (from_node <> to_node AND ST_Length(geom) > 0 AND NOT ST_IsEmpty(geom)
           AND ST_CoveredBy(geom, ST_MakeEnvelope(-180,-90,180,90,4326)))
);
CREATE INDEX road_segments_geom_gix ON road_segments USING gist (geom);
CREATE INDEX road_segments_from_idx ON road_segments(dataset_id, from_node);
CREATE INDEX road_segments_to_idx ON road_segments(dataset_id, to_node);

CREATE TABLE weather_observations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id text NOT NULL REFERENCES data_sources, zone_id text NOT NULL REFERENCES zones,
    observed_at timestamptz NOT NULL, ingested_at timestamptz NOT NULL DEFAULT now(),
    origin origin_kind NOT NULL, temperature_c real, humidity_pct real CHECK (humidity_pct BETWEEN 0 AND 100),
    rainfall_mm real CHECK (rainfall_mm >= 0), wind_kmh real CHECK (wind_kmh >= 0),
    wind_degrees real CHECK (wind_degrees >= 0 AND wind_degrees < 360),
    UNIQUE (zone_id, observed_at, source_id)
);
CREATE TABLE air_observations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id text NOT NULL REFERENCES data_sources, zone_id text NOT NULL REFERENCES zones,
    observed_at timestamptz NOT NULL, ingested_at timestamptz NOT NULL DEFAULT now(), origin origin_kind NOT NULL,
    us_aqi real CHECK (us_aqi >= 0), pm25_ug_m3 real CHECK (pm25_ug_m3 >= 0),
    pm10_ug_m3 real CHECK (pm10_ug_m3 >= 0), co_ug_m3 real, no2_ug_m3 real, ozone_ug_m3 real,
    UNIQUE (zone_id, observed_at, source_id)
);
CREATE TABLE traffic_observations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id text NOT NULL REFERENCES data_sources, road_id text NOT NULL REFERENCES road_segments,
    observed_at timestamptz NOT NULL, ingested_at timestamptz NOT NULL DEFAULT now(), origin origin_kind NOT NULL,
    volume_vehicles_hour real NOT NULL CHECK (volume_vehicles_hour >= 0), speed_kmh real CHECK (speed_kmh >= 0),
    UNIQUE (road_id, observed_at, source_id)
);
CREATE TABLE sensors (
    id text PRIMARY KEY, zone_id text NOT NULL REFERENCES zones, kind text NOT NULL,
    unit text NOT NULL, origin origin_kind NOT NULL, interval_seconds integer NOT NULL CHECK (interval_seconds > 0),
    geom geometry(Point,4326) NOT NULL,
    CHECK (NOT ST_IsEmpty(geom) AND ST_X(geom) BETWEEN -180 AND 180 AND ST_Y(geom) BETWEEN -90 AND 90)
);
CREATE INDEX sensors_geom_gix ON sensors USING gist (geom);
CREATE TABLE sensor_readings (
    sensor_id text NOT NULL REFERENCES sensors, observed_at timestamptz NOT NULL,
    value double precision NOT NULL, ingested_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(sensor_id, observed_at)
);
CREATE TABLE sensor_alerts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sensor_id text NOT NULL REFERENCES sensors,
    raised_at timestamptz NOT NULL, reason text NOT NULL, resolved_at timestamptz CHECK (resolved_at >= raised_at)
);
CREATE TABLE flood_assessments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, zone_id text NOT NULL REFERENCES zones,
    assessed_at timestamptz NOT NULL, method_version text NOT NULL, score real NOT NULL CHECK (score BETWEEN 0 AND 1),
    factors jsonb NOT NULL, UNIQUE(zone_id, assessed_at, method_version)
);
CREATE TABLE pipeline_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, source_id text NOT NULL REFERENCES data_sources,
    started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz CHECK (finished_at >= started_at),
    status text NOT NULL CHECK (status IN ('running','succeeded','failed')), watermark timestamptz,
    records_read integer NOT NULL DEFAULT 0 CHECK (records_read >= 0),
    records_written integer NOT NULL DEFAULT 0 CHECK (records_written >= 0)
);
CREATE INDEX pipeline_runs_time_idx ON pipeline_runs(source_id, started_at DESC);
CREATE TABLE quality_results (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, run_id bigint NOT NULL REFERENCES pipeline_runs,
    rule text NOT NULL, failures integer NOT NULL CHECK (failures >= 0), details jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE model_registry (
    id text PRIMARY KEY, model_name text NOT NULL, version text NOT NULL, trained_at timestamptz NOT NULL,
    data_origin origin_kind NOT NULL, metrics jsonb NOT NULL, artifact_uri text NOT NULL, UNIQUE(model_name, version)
);
CREATE TABLE traffic_predictions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, model_id text NOT NULL REFERENCES model_registry,
    road_id text NOT NULL REFERENCES road_segments, issued_at timestamptz NOT NULL, target_at timestamptz NOT NULL,
    volume_vehicles_hour real NOT NULL CHECK (volume_vehicles_hour >= 0),
    CHECK (target_at > issued_at), UNIQUE(road_id, target_at, model_id, issued_at)
);
CREATE TABLE simulation_scenarios (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint NOT NULL REFERENCES users,
    kind text NOT NULL CHECK (kind IN ('closure','surge','rainfall','capacity')),
    parameters jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE simulation_executions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, scenario_id bigint NOT NULL REFERENCES simulation_scenarios,
    dataset_id text NOT NULL REFERENCES spatial_datasets, seed bigint NOT NULL, engine_version text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz CHECK (finished_at >= started_at)
);
CREATE TABLE simulation_results (
    execution_id bigint PRIMARY KEY REFERENCES simulation_executions,
    baseline jsonb NOT NULL, outcome jsonb NOT NULL
);
CREATE TABLE city_alerts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, zone_id text REFERENCES zones, origin origin_kind NOT NULL,
    issued_at timestamptz NOT NULL, severity text NOT NULL CHECK (severity IN ('info','warning','critical')),
    message text NOT NULL
);
CREATE TABLE reports (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(), format text NOT NULL CHECK (format IN ('csv','json','pdf')),
    provenance jsonb NOT NULL, artifact_uri text NOT NULL
);
CREATE TABLE activity_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint REFERENCES users,
    occurred_at timestamptz NOT NULL DEFAULT now(), action text NOT NULL
);
CREATE INDEX activity_logs_user_time_idx ON activity_logs(user_id, occurred_at DESC);

-- Ignore point-only boundary contacts. Clip crossing roads before measuring in UTM zone 43N.
CREATE VIEW zone_network AS
SELECT z.id, z.name, d.origin::text AS provenance, d.id AS dataset_id,
       count(r.id) FILTER (WHERE ST_Length(overlap.geom) > 0)::integer AS road_count,
       coalesce(sum(ST_Length(ST_Transform(overlap.geom,32643))), 0) AS road_length_m
FROM zones z JOIN spatial_datasets d ON d.id = z.dataset_id
LEFT JOIN road_segments r ON r.dataset_id = z.dataset_id AND ST_Intersects(z.geom,r.geom)
LEFT JOIN LATERAL (SELECT ST_Intersection(z.geom,r.geom) AS geom) overlap ON true
GROUP BY z.id, z.name, d.origin, d.id;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA urban TO urbantwin_reader;
        GRANT SELECT ON urban.data_sources, urban.zone_network TO urbantwin_reader;
    END IF;
END $$;
