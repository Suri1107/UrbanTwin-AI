# UrbanTwin-AI

**UrbanTwin AI** is an educational geospatial digital twin for Bengaluru, India, developed by Suraj K. Its workspace exposes source provenance and PostGIS road-network summaries for two synthetic study cells.

![Bengaluru workspace showing the API connection and source registry](docs/images/workspace.png)

## Try the foundation

From a checkout with Python 3 and Docker Compose v2:

```sh
python scripts/configure_database.py
docker compose up --build -d --wait
```

Open [the workspace](http://127.0.0.1:5173), expand a source, and inspect its provenance, licence and planned refresh interval. The footer shows the timestamp of the last API check in Bengaluru time. Explore [Swagger UI](http://127.0.0.1:5173/api/docs) or [the OpenAPI contract](http://127.0.0.1:5173/api/openapi.json). Stop with `docker compose down`.

Windows and Linux/macOS native startup, dependency installation and test commands are in the [setup guide](docs/SETUP.md).

## What runs today

| Capability | Implementation |
| --- | --- |
| API liveness | FastAPI reports an actual request timestamp, environment and version |
| Dataset discovery | Pydantic-validated metadata for OpenStreetMap streets, Open-Meteo weather and CAMS air quality |
| Frontend | React, TypeScript and Vite with category filtering, expandable provenance, mobile layout and retry |
| Spatial persistence | PostgreSQL 17, PostGIS 3.7, Alembic, pooled connections and a read-only API login |
| Study network | Two synthetic zones, four nodes and four directed road segments. The zone view clips roads and measures lengths in metres. |
| Verification | 17 Pytest checks and four browser tests passed locally. A real restart and fresh-database restore reproduced the seeded spatial fingerprint. |

The city illustration uses procedural concept geometry. Geographic measurements, ingestion runs and city indicators arrive in later milestones. The source registry records this distinction explicitly.

## Architecture

```mermaid
flowchart LR
    Browser[React workspace] --> Proxy[Vite or Nginx]
    Proxy --> API[FastAPI modular monolith]
    API --> DB[(PostgreSQL and PostGIS)]
    DB --> Catalog[Source registry and zone summaries]
    Inputs[OSM and atmospheric models] -. planned ingestion .-> Bronze[Bronze raw snapshots]
    Bronze -.-> Silver[Silver normalized records]
    Silver -.-> Gold[Gold spatial aggregates]
    Gold -.-> API
```

The proposed data plane uses PostgreSQL/PostGIS for spatial joins and durable application state, with Parquet for reproducible analytical snapshots. The graph simulator and forecasting model will consume versioned inputs. Implementation boundaries and evidence requirements are in the [architecture](docs/ARCHITECTURE.md), [model card](docs/MODEL_CARD.md) and [simulation methodology](docs/SIMULATION_METHODOLOGY.md).

## Project records

- [Milestone status](PROJECT_STATUS.md), [15-day roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)
- [Database setup, backup and restoration](docs/DATABASE.md), [dataset credits](docs/DATA_SOURCES.md) and [data dictionary](docs/DATA_DICTIONARY.md)
- [Limitations and security scope](docs/KNOWN_LIMITATIONS.md) and [interview guide](docs/INTERVIEW_GUIDE.md)

The repository contains sample configuration only. Local environment files, raw datasets, generated model weights and dependency directories are ignored.
