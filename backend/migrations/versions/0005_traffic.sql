CREATE SCHEMA traffic;
CREATE TABLE traffic.scenarios (
    id text PRIMARY KEY REFERENCES urban.data_sources,
    dataset_id text NOT NULL UNIQUE REFERENCES urban.spatial_datasets,
    version text NOT NULL, seed integer NOT NULL, timezone text NOT NULL,
    first_day date NOT NULL, last_day date NOT NULL CHECK (last_day >= first_day)
);
CREATE TABLE traffic.corridors (
    road_id text PRIMARY KEY REFERENCES urban.road_segments,
    sector text NOT NULL CHECK (sector IN ('North','East','South','West')),
    demand_factor numeric NOT NULL CHECK (demand_factor > 0)
);
CREATE VIEW traffic.network AS
    SELECT r.id,r.name,c.sector,r.free_speed_kmh,r.capacity_vehicles_hour,
        r.from_node,r.to_node,ST_AsGeoJSON(r.geom,5)::jsonb AS geometry,s.id AS scenario
    FROM traffic.corridors c JOIN urban.road_segments r ON r.id=c.road_id
    JOIN traffic.scenarios s ON s.dataset_id=r.dataset_id;
CREATE VIEW traffic.hours AS
    SELECT t.road_id,t.source_id AS scenario,t.observed_at,
        (t.observed_at AT TIME ZONE s.timezone)::date AS day,
        extract(hour FROM t.observed_at AT TIME ZONE s.timezone)::int AS hour,
        t.volume_vehicles_hour AS volume,t.speed_kmh AS speed,
        round((100*(1-t.speed_kmh::numeric/r.free_speed_kmh::numeric)),1) AS congestion
    FROM urban.traffic_observations t JOIN traffic.scenarios s ON s.id=t.source_id
    JOIN urban.road_segments r ON r.id=t.road_id AND r.dataset_id=s.dataset_id
    WHERE t.origin='synthetic';
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA traffic TO urbantwin_reader;
        GRANT SELECT ON traffic.scenarios, traffic.network, traffic.hours TO urbantwin_reader;
    END IF;
END $$;
