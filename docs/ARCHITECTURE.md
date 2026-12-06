# System architecture

React fetches liveness, source metadata and spatial summaries over the same origin. Vite or Nginx proxies API requests. In Compose, a one-shot Alembic and seed service initializes PostgreSQL/PostGIS before the API starts. FastAPI reads city data through a restricted connection. Account writes use scoped PostgreSQL functions. Native startup without database configuration serves the version-controlled catalog. A configured database outage returns HTTP 503 for data routes. Process liveness stays independent. Each request logs its method, path, status and duration.

| Path | Responsibility |
| --- | --- |
| backend/app | REST endpoints, response contracts and source catalog |
| backend/tests | API and PostGIS integration tests |
| backend/app/pipeline | Provider acquisition, offline captures, validation, transactional loading and lineage API |
| frontend/src | City workspace, source inspection and conceptual city illustration |
| frontend/tests | Browser acceptance against the actual backend |
| docs | Setup, evidence, data and methodology |
| .github/workflows | Dependency installation, checks and container smoke test |

## Account flow

The public city overview links to `/workspace`. FastAPI uses an HTTP-only, SameSite=Strict cookie scoped to `/api/v1`. Opaque tokens expire after 24 hours. PostgreSQL stores their SHA-256 digests. Sign-out revokes the session. Mutating requests require the `X-UrbanTwin-Request: workspace` header. The app serves browser requests through its same-origin proxy and enables Secure cookies in production.

PostgreSQL pgcrypto hashes passwords with salted bcrypt at cost 12. Authentication attempts share persistent ten-minute budgets of eight per normalized email and sixty per connecting client. Clients behind the same proxy share its budget. Every demo receives its own account. Sign-up and demo creation remove expired demo accounts.

Authenticated `GET /api/v1/users/me` and `PUT /api/v1/users/me` read and update the session owner. `GET /api/v1/analytics/history` returns available daily means for the chosen metric, counting back from its latest available UTC day. The graph preserves missing days and reports each daily mean’s accepted hour count.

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

## Data processing boundaries

Milestone 2 implements SQLAlchemy pooling, Alembic, spatial indexes and transactional tests. Milestone 3 introduces Bronze/Silver/Gold processing. Preserve original source payloads, checksums and fetch times. Give observations stable source/entity/event-time keys. Commit a successful batch and its watermark together. See the [database guide](DATABASE.md) for schema relationships and startup order.

Persist user-owned simulations, predictions, alerts, reports and preferences in the database. Execute ingestion, simulation and forecasting through explicit service functions. A single scheduler can call the same functions as a CLI. Introduce a queue only when measured workloads justify it.

Map geometries use WGS84 at exchange boundaries. Use a local projected coordinate system for distance, area and capacity-related calculations. Validate bounding boxes and compare spatial-index query plans during the database milestone.
