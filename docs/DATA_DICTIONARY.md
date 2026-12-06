# Foundation API data dictionary

`GET /api/v1/health` reports process liveness. `status` is “ok” on successful response. `version` identifies the API, `environment` comes from server configuration, and `checked_at` is the server's UTC response timestamp. It does not measure freshness of city data.

`GET /api/v1/sources` returns the catalog in file order. Supply optional `category=geography|weather|environment` for exact filtering. An unsupported category yields HTTP 422. Read the machine contract at `/api/openapi.json`.

| Source field | Meaning |
| --- | --- |
| id | Unique stable catalog key |
| name, provider | Dataset label and publisher |
| category | UI and API domain |
| provenance | Origin of geometry or model field |
| source_url, license | HTTPS source reference and redistribution licence label |
| coverage | Intended geographic extent or model grid |
| planned_frequency | Intended ingestion cadence |
| description | Intended analytic use |
| ingestion_status | “planned” until a run writes values, then “ingested” |
| last_ingested_at | Database timestamp of the most recent batch that added accepted hours. An identical replay leaves it unchanged. |

See the [pipeline dictionary and read-only API](PIPELINE.md) for Bronze content hashes, Silver row indexes, Gold coverage, run statistics and quarantine reasons.

## PostGIS and relational storage

`GET /api/v1/zones` returns `id`, `name`, `dataset_id`, `provenance`, `road_count` and `road_length_m`. Each segment counts once per cell where it overlaps over a positive length. Lengths use clipped lines projected to EPSG:32643. Geometries are stored in longitude/latitude order in EPSG:4326. A shared-boundary line could belong to both cells under this intersection rule. The seed has no boundary-aligned lines.

| Relations in schema urban | Keys and interpretation |
| --- | --- |
| data_sources, spatial_datasets | Text source IDs and versioned geometry dataset IDs. Synthetic network provenance is independent of provider ingestion. |
| zones, road_nodes, road_segments | Text feature IDs, dataset foreign keys, polygon/point/line geometries and GiST indexes. Directed endpoints reference nodes in the same dataset. |
| users, user_preferences, activity_logs | Generated user ID, case-insensitive unique email, hashed password field, one preferences row per user and timestamped actions. |
| weather_observations, air_observations, traffic_observations | Unique per zone or road, event time and source. Explicit units, origin, and separate ingestion time. |
| sensors, sensor_readings, sensor_alerts | Typed point geometry, units, sampling interval, readings keyed by sensor and time, fault interval. |
| flood_assessments, city_alerts | Versioned zone score in [0,1] with factors, and time-stamped severity and source kind for alerts. |
| pipeline_runs, quality_results | Run identity, timestamps, status, watermark and counts. Rule failures reference the run. |
| model_registry, traffic_predictions | Versioned artifact and metrics, with predictions keyed by road, target time, model and issue time. |
| simulation_scenarios, simulation_executions, simulation_results | User-owned parameters, seeded graph-version execution, and one baseline/outcome pair per execution. |
| reports | User, creation time, export format, provenance and artifact reference. |

The schema migration and operations guide include the full relationships and backup procedure. [Database operations](DATABASE.md)
