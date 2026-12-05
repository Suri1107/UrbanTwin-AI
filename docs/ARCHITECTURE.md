# System architecture

The foundation has two processes. React fetches service liveness and a read-only dataset catalog over the same origin. Vite provides the local proxy. The Compose frontend uses Nginx and service DNS. FastAPI validates its versioned registry on startup and exits on invalid metadata or duplicate IDs. Each request emits a structured method, path, status and duration log. Raw query strings and request bodies are excluded.

| Path | Responsibility |
| --- | --- |
| backend/app | REST endpoints, response contracts and source catalog |
| backend/tests | API integration tests |
| frontend/src | City workspace, source inspection and conceptual city illustration |
| frontend/tests | Browser acceptance against the actual backend |
| docs | Setup, evidence, data and methodology |
| .github/workflows | Dependency installation, checks and container smoke test |

## Target data flow

```mermaid
flowchart TD
  Sources[External providers and seeded generators] --> Ingest[Incremental ingestion]
  Ingest --> Bronze[Immutable raw payloads plus metadata]
  Bronze --> Silver[Validation, units, UTC, deduplication and spatial joins]
  Silver --> Gold[Zone and time aggregates]
  Silver --> Graph[Versioned road graph]
  Gold --> Train[Chronological training and evaluation]
  Graph --> Scenario[Scenario engine]
  Gold --> DB[(PostgreSQL and PostGIS)]
  Train --> DB
  Scenario --> DB
  DB --> API[FastAPI]
  API --> UI[React city workspace]
```

## Planned implementation boundaries

Milestone 2 introduces SQLAlchemy, Alembic, spatial indexes and PostgreSQL transaction tests. Milestone 3 adds a data_engineering package and ignored Bronze/Silver/Gold output directories. Preserve original source payloads and record checksums and fetch times. Give each normalized observation a stable source/entity/event-time key. Commit each successful batch with its watermark so retries cannot advance over failed work.

Persist user-owned simulations, predictions, alerts, reports and preferences in the database. Execute ingestion, simulation and forecasting through explicit service functions. A single scheduler can call the same functions as a CLI. Introduce a queue only when measured workloads justify it.

Map geometries use WGS84 at exchange boundaries. Use a local projected coordinate system for distance, area and capacity-related calculations. Validate bounding boxes and compare spatial-index query plans during the database milestone.
