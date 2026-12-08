-- Snapshot the migrated revision, complete fixture geometries, metadata and computed joins.
WITH records AS (
    SELECT 'revision' AS kind, to_jsonb(t)::text AS payload FROM public.alembic_version t
    UNION ALL SELECT 'source', to_jsonb(t)::text FROM urban.data_sources t
    UNION ALL SELECT 'dataset', to_jsonb(t)::text FROM urban.spatial_datasets t
    UNION ALL SELECT 'zone', to_jsonb(t)::text FROM urban.zones t
    UNION ALL SELECT 'node', to_jsonb(t)::text FROM urban.road_nodes t
    UNION ALL SELECT 'road', to_jsonb(t)::text FROM urban.road_segments t
    UNION ALL SELECT 'summary', to_jsonb(t)::text FROM urban.zone_network t
    UNION ALL SELECT 'bronze', to_jsonb(t)::text FROM bronze.downloads t
    UNION ALL SELECT 'silver', to_jsonb(t)::text FROM silver.hourly_values t
    UNION ALL SELECT 'gold', to_jsonb(t)::text FROM gold.daily_means t
    UNION ALL SELECT 'traffic-run', to_jsonb(t)::text FROM traffic.scenarios t
    UNION ALL SELECT 'traffic-corridor', to_jsonb(t)::text FROM traffic.corridors t
    UNION ALL SELECT 'traffic-reading', to_jsonb(t)::text FROM urban.traffic_observations t
    UNION ALL SELECT 'environment-download', to_jsonb(t)::text FROM environment.downloads t
    UNION ALL SELECT 'environment-refresh', to_jsonb(t)::text FROM environment.refresh t
    UNION ALL SELECT 'sensor', to_jsonb(t)::text FROM urban.sensors t
    UNION ALL SELECT 'sensor-config', to_jsonb(t)::text FROM iot.devices t
    UNION ALL SELECT 'sensor-frame', to_jsonb(t)::text FROM iot.frames t
    UNION ALL SELECT 'model', to_jsonb(t)::text FROM urban.model_registry t
    UNION ALL SELECT 'prediction', to_jsonb(t)::text FROM urban.traffic_predictions t
    UNION ALL SELECT 'artifact', to_jsonb(t)::text FROM forecast.artifacts t
    UNION ALL SELECT 'forecast-corridor', to_jsonb(t)::text FROM forecast.corridors t
    UNION ALL SELECT 'sensor-reading', to_jsonb(t)::text FROM urban.sensor_readings t
    UNION ALL SELECT 'sensor-alert', to_jsonb(t)::text FROM urban.sensor_alerts t
    UNION ALL SELECT 'map-source', to_jsonb(t)::text FROM citymap.snapshot t
    UNION ALL SELECT 'map-feature', to_jsonb(t)::text FROM citymap.features t
)
SELECT md5(string_agg(kind || payload, E'\n' ORDER BY kind, payload)) FROM records;
