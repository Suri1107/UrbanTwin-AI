CREATE SCHEMA citymap;
CREATE TABLE citymap.extract (
    sha256 text PRIMARY KEY, body bytea NOT NULL, source_url text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE citymap.features (
    osm_id bigint NOT NULL, kind text NOT NULL CHECK (kind IN ('road','building')),
    name text NOT NULL, class text NOT NULL, version integer NOT NULL, edited_at timestamptz NOT NULL,
    height_m double precision, height_basis text, sha256 text NOT NULL REFERENCES citymap.extract,
    geom geometry(Geometry,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
    PRIMARY KEY(osm_id,kind)
);
CREATE INDEX map_features_gix ON citymap.features USING gist(geom);
CREATE VIEW citymap.study AS
SELECT z.id,z.name,'zone'::text AS kind,z.geom::geometry AS geom
FROM urban.zones z WHERE dataset_id='blr-demo-v1'
UNION ALL
SELECT r.id,r.name,'road',r.geom FROM urban.road_segments r WHERE dataset_id='blr-demo-v1';
CREATE VIEW citymap.snapshot AS SELECT sha256,source_url,imported_at FROM citymap.extract;
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA citymap TO urbantwin_reader;
        GRANT SELECT ON citymap.features,citymap.snapshot,citymap.study TO urbantwin_reader;
    END IF;
END $$;
