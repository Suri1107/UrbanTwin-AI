# UrbanTwin-AI

**UrbanTwin AI** is an educational geospatial digital twin for Bengaluru, India, developed by Suraj K. Its workspace exposes source provenance and PostGIS road-network summaries for two synthetic study cells.

![Bengaluru dashboard with its rotatable city model and pipeline figures](docs/images/workspace.png)

## Try the foundation

From a checkout with Python 3 and Docker Compose v2:

```sh
python scripts/configure_database.py
docker compose up --build -d --wait
```

Open [the workspace](http://127.0.0.1:5173). The coloured skyline rotates automatically. Drag to turn it and release to resume the orbit. With the model focused, the arrow keys turn it and Space toggles motion. Reduced-motion settings keep it still until you turn it manually. Select **Street map** to explore Bengaluru or **Explore sources** to inspect a provider’s licence and refresh interval. The footer shows the timestamp of the last API check in Bengaluru time. Explore [Swagger UI](http://127.0.0.1:5173/api/docs) or [the OpenAPI contract](http://127.0.0.1:5173/api/openapi.json). Stop with `docker compose down`.

Windows and Linux/macOS native startup, dependency installation and test commands are in the [setup guide](docs/SETUP.md).

## Bengaluru command centre

![Signed-in command centre with daily temperature and observation coverage](docs/images/command-centre.png)

Open [My workspace](http://127.0.0.1:5173/workspace) to create an account or try an isolated demo. Use **City map** for the street map and study cells, and **Data engineering** for original downloads and run checks. The latest mean on **Overview** links directly to its date and source. In **Preferences**, choose temperature or PM2.5 and save a 7-, 14- or 30-day history window. Select **Line**, **Scatter**, **Bar** or **Area** to explore values by date. **Pie** shows complete, partial and missing days. The same controls appear in each hourly pipeline drill-down, where the pie counts accepted hourly records by six-hour interval and shows any missing hours.

## Trace a number

Open [Pipeline evidence](http://127.0.0.1:5173/#pipeline), choose December 4, 2026 and click **Mean temperature**. The displayed 22.84 °C comes from 24 hourly model values. Move across the hourly chart or focus it and use the arrow keys to read each value. Inspect the sum, expand the hourly rows and download the original JSON to reproduce the result. Compose loads that day from two small archived provider responses. [Pipeline commands, checks and source credits](docs/PIPELINE.md)

## What runs today

![Tracing the December 4 mean temperature through its source and checks](docs/images/pipeline-evidence.png)

| Capability | Implementation |
| --- | --- |
| API liveness | FastAPI reports an actual request timestamp, environment and version |
| Dataset discovery | Pydantic-validated metadata for OpenStreetMap streets, Open-Meteo weather and CAMS air quality |
| Frontend | React, TypeScript and Vite with category filtering, expandable provenance, mobile layout and retry |
| Spatial persistence | PostgreSQL 17, PostGIS 3.7, Alembic, pooled connections and a restricted web login |
| Study network | Two synthetic zones, four nodes and four directed road segments. The zone view clips roads and measures lengths in metres. |
| Ingestion | PostgreSQL Bronze downloads, validated Silver observations, daily Gold views, quarantine and execution history |
| Accounts | Cookie sessions, per-user preferences and daily environmental history for the West study cell |
| Verification | 27 Pytest checks and ten browser tests passed locally, including concurrent replay and tracing a displayed mean to its original bytes. |

The city illustration and study network use synthetic geometry. The environmental pipeline uses real provider downloads containing modelled fields for one Bengaluru reference point.

## Architecture

```mermaid
flowchart LR
    Browser[React workspace] --> Proxy[Vite or Nginx]
    Proxy --> API[FastAPI modular monolith]
    API --> DB[(PostgreSQL and PostGIS)]
    DB --> Catalog[Source registry and zone summaries]
    Inputs[Open-Meteo and CAMS] --> Bronze[Original model downloads]
    Bronze --> Silver[Validated hourly values]
    Silver --> Gold[Daily means with lineage]
    Gold --> API
```

The proposed data plane uses PostgreSQL/PostGIS for spatial joins and durable application state, with Parquet for reproducible analytical snapshots. The graph simulator and forecasting model will consume versioned inputs. Implementation boundaries and evidence requirements are in the [architecture](docs/ARCHITECTURE.md), [model card](docs/MODEL_CARD.md) and [simulation methodology](docs/SIMULATION_METHODOLOGY.md).

## Project records

- [Milestone status](PROJECT_STATUS.md), [15-day roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)
- [Database setup, backup and restoration](docs/DATABASE.md), [dataset credits](docs/DATA_SOURCES.md) and [data dictionary](docs/DATA_DICTIONARY.md)
- [Limitations and security scope](docs/KNOWN_LIMITATIONS.md) and [interview guide](docs/INTERVIEW_GUIDE.md)

The repository contains sample configuration only. Local environment files, raw datasets, generated model weights and dependency directories are ignored.
