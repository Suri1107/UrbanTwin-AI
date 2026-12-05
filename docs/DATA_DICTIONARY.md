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
| ingestion_status | Currently “planned” |
| last_ingested_at | Nullable UTC timestamp, empty until successful ingestion |

Milestone 2 will extend this document with database table keys, relationships, spatial reference systems and indexes. Observation event time, provider issue time and ingestion time require distinct columns.
