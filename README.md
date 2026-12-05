# UrbanTwin-AI

**UrbanTwin AI** is an educational geospatial digital twin for Bengaluru, India, developed by Suraj K. The first milestone delivers a runnable workspace for inspecting the sources that will feed the city model.

![Bengaluru workspace showing the API connection and source registry](docs/images/workspace.png)

## Try the foundation

From a checkout with Docker Compose v2:

```sh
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
| Local operation | Both services run on loopback without credentials. The registry works offline after installation. |
| Verification | Five Pytest API checks and four Playwright browser checks passed locally. ESLint, Prettier and the production build are part of CI. |

The city illustration uses procedural concept geometry. Geographic measurements, ingestion runs and city indicators arrive in later milestones. The source registry records this distinction explicitly.

## Architecture

```mermaid
flowchart LR
    Browser[React workspace] --> Proxy[Vite or Nginx]
    Proxy --> API[FastAPI modular monolith]
    API --> Catalog[Validated source registry]
    Inputs[OSM and atmospheric models] -. planned ingestion .-> Bronze[Bronze raw snapshots]
    Bronze -.-> Silver[Silver normalized records]
    Silver -.-> Gold[Gold spatial aggregates]
    Gold -.-> API
```

The proposed data plane uses PostgreSQL/PostGIS for spatial joins and durable application state, with Parquet for reproducible analytical snapshots. The graph simulator and forecasting model will consume versioned inputs. Implementation boundaries and evidence requirements are in the [architecture](docs/ARCHITECTURE.md), [model card](docs/MODEL_CARD.md) and [simulation methodology](docs/SIMULATION_METHODOLOGY.md).

## Project records

- [Milestone status](PROJECT_STATUS.md), [15-day roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)
- [Dataset credits and access conditions](docs/DATA_SOURCES.md) and [API data dictionary](docs/DATA_DICTIONARY.md)
- [Limitations and security scope](docs/KNOWN_LIMITATIONS.md) and [interview guide](docs/INTERVIEW_GUIDE.md)

The repository contains sample configuration only. Local environment files, raw datasets, generated model weights and dependency directories are ignored.
