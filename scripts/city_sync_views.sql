-- Install once as local database owner. Only these projections can be mirrored.
BEGIN;
CREATE SCHEMA IF NOT EXISTS city_sync;
REVOKE ALL ON SCHEMA city_sync FROM PUBLIC;
SET LOCAL search_path = pg_catalog, public;

CREATE OR REPLACE VIEW city_sync.sensors AS
SELECT d.label,s.kind,s.unit,s.interval_seconds,s.origin::text AS origin,
       s.id AS sensor_id,s.zone_id,ST_X(s.geom) AS longitude,ST_Y(s.geom) AS latitude,s.geom::text AS geom
FROM urban.sensors s JOIN iot.devices d ON d.sensor_id=s.id;

CREATE OR REPLACE VIEW city_sync.sensor_readings AS
SELECT r.sensor_id,r.observed_at AT TIME ZONE 'Asia/Kolkata' AS observed_at_ist,
       r.value,s.unit,s.origin::text AS origin,r.ingested_at AT TIME ZONE 'Asia/Kolkata' AS ingested_at_ist
FROM urban.sensor_readings r JOIN urban.sensors s ON s.id=r.sensor_id;

CREATE OR REPLACE VIEW city_sync.sensor_alerts AS
SELECT a.sensor_id,a.reason,a.raised_at AT TIME ZONE 'Asia/Kolkata' AS raised_at_ist,
       a.resolved_at AT TIME ZONE 'Asia/Kolkata' AS resolved_at_ist,s.origin::text AS origin,a.id
FROM urban.sensor_alerts a JOIN urban.sensors s ON s.id=a.sensor_id;

CREATE OR REPLACE VIEW city_sync.traffic AS
SELECT n.name AS corridor,t.observed_at AT TIME ZONE 'Asia/Kolkata' AS observed_at_ist,
       t.volume AS vehicles_hour,t.speed AS speed_kmh,t.congestion AS congestion_pct,
       'synthetic'::text AS origin,t.road_id,t.scenario AS source_id
FROM traffic.hours t JOIN traffic.network n ON n.id=t.road_id AND n.scenario=t.scenario;

CREATE OR REPLACE VIEW city_sync.traffic_predictions AS
SELECT road_id,target_at AT TIME ZONE 'Asia/Kolkata' AS target_at_ist,volume_vehicles_hour,
       'experimental'::text AS origin,issued_at AT TIME ZONE 'Asia/Kolkata' AS issued_at_ist,model_id,id
FROM urban.traffic_predictions;

CREATE OR REPLACE VIEW city_sync.city_map AS
SELECT kind,name,class,height_m,height_basis,ST_X(point) AS longitude,ST_Y(point) AS latitude,
       osm_id,edited_at AT TIME ZONE 'Asia/Kolkata' AS edited_at_ist,
       'OpenStreetMap contributors (ODbL)'::text AS source, point::text AS geom
FROM citymap.features CROSS JOIN LATERAL ST_PointOnSurface(geom) AS point;

CREATE OR REPLACE VIEW city_sync.zones AS
SELECT z.name,z.id,z.dataset_id,d.origin::text AS origin,ST_AsGeoJSON(z.geom,8)::jsonb AS boundary,
       z.geom::text AS geom FROM urban.zones z JOIN urban.spatial_datasets d ON d.id=z.dataset_id;

CREATE OR REPLACE VIEW city_sync.daily_means AS
SELECT zone_name,day,metric,mean_value,unit,hours,provenance,source_id,zone_id,total FROM gold.daily_means;

CREATE OR REPLACE VIEW city_sync.weather_history AS
SELECT zone_id,observed_at AT TIME ZONE 'Asia/Kolkata' AS observed_at_ist,temperature_c,
       humidity_pct,rainfall_mm,wind_kmh,wind_degrees,origin::text AS origin,source_id,id
FROM urban.weather_observations;

CREATE OR REPLACE VIEW city_sync.air_history AS
SELECT zone_id,observed_at AT TIME ZONE 'Asia/Kolkata' AS observed_at_ist,us_aqi,pm25_ug_m3,
       pm10_ug_m3,co_ug_m3,no2_ug_m3,ozone_ug_m3,origin::text AS origin,source_id,id
FROM urban.air_observations;

-- Keep edition and model hour separate. Each file can cover overlapping forecast windows.
CREATE OR REPLACE VIEW city_sync.weather AS
SELECT place AS area,(t::timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' AS model_hour_ist,
       (loc->'values'->'temperature_2m'->>(i::int-1))::numeric AS temperature_c,
       (loc->'values'->'relative_humidity_2m'->>(i::int-1))::numeric AS humidity_pct,
       (loc->'values'->'precipitation'->>(i::int-1))::numeric AS rainfall_mm,
       (loc->'values'->'wind_speed_10m'->>(i::int-1))::numeric AS wind_kmh,
       (loc->'values'->'wind_direction_10m'->>(i::int-1))::numeric AS wind_degrees,
       d.id AS edition,d.fetched_at AT TIME ZONE 'Asia/Kolkata' AS fetched_at_ist,
       d.source_id,'modelled'::text AS origin
FROM environment.downloads d CROSS JOIN LATERAL jsonb_each(d.locations) AS sites(place,loc)
CROSS JOIN LATERAL jsonb_array_elements_text(loc->'times') WITH ORDINALITY AS times(t,i)
WHERE d.feed='weather';

CREATE OR REPLACE VIEW city_sync.air_quality AS
SELECT place AS area,(t::timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' AS model_hour_ist,
       (loc->'values'->'us_aqi'->>(i::int-1))::numeric AS us_aqi,
       (loc->'values'->'pm2_5'->>(i::int-1))::numeric AS pm25_ug_m3,
       (loc->'values'->'pm10'->>(i::int-1))::numeric AS pm10_ug_m3,
       (loc->'values'->'carbon_monoxide'->>(i::int-1))::numeric AS co_ug_m3,
       (loc->'values'->'nitrogen_dioxide'->>(i::int-1))::numeric AS no2_ug_m3,
       (loc->'values'->'ozone'->>(i::int-1))::numeric AS ozone_ug_m3,
       d.id AS edition,d.fetched_at AT TIME ZONE 'Asia/Kolkata' AS fetched_at_ist,
       d.source_id,'modelled'::text AS origin
FROM environment.downloads d CROSS JOIN LATERAL jsonb_each(d.locations) AS sites(place,loc)
CROSS JOIN LATERAL jsonb_array_elements_text(loc->'times') WITH ORDINALITY AS times(t,i)
WHERE d.feed='air';

GRANT USAGE ON SCHEMA city_sync TO urbantwin_reader;
GRANT SELECT ON city_sync.sensors,city_sync.sensor_readings,city_sync.sensor_alerts,
    city_sync.traffic,city_sync.traffic_predictions,city_sync.city_map,city_sync.zones,
    city_sync.daily_means,city_sync.weather_history,city_sync.air_history,
    city_sync.weather,city_sync.air_quality TO urbantwin_reader;
COMMIT;
