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

## Data engineering and runtime boundaries

```mermaid
flowchart TD
  Downloads[Archived Open-Meteo and CAMS responses] --> Bronze[Original payloads and SHA-256]
  Bronze --> Silver[Validated hourly records]
  Silver --> Gold[Daily means and coverage]
  Bronze --> Audit[Run history and quarantine]
  Gold --> DB[(PostgreSQL and PostGIS)]
  Audit --> DB
  Generated[Seeded corridor demand] --> Train[Chronological forecast evaluation]
  Generated --> Scenario[Incremental traffic assignment]
  Train --> DB
  Scenario --> DB
  Workers[Environment archive and virtual sensor clock] --> DB
  DB --> API[FastAPI]
  Tiles[Versioned local street tiles] --> Index[Directed graph and place names]
  Index --> Router[Dijkstra planner]
  Speeds[Recent BMTC speeds] --> Router
  Router --> API
  Weather[Current point weather] --> API
  API --> UI[React workspace]
```

## City map rendering

MapLibre loads when a user opens City map or Traffic intelligence. In City map, the overview waits until the approach to street level before preparing the glass and masonry textures. At source zoom 14 a dedicated browser worker separates merged building polygons and assigns a stable material seed. It replaces the building layer in the tile while copying all other fields unchanged. The browser retains the original tile for fallback if worker startup or transformation fails. Changing views releases the worker. [Website review measurements](../PROJECT_STATUS.md#map-measurements) cover loading, perspective changes and a 28-tile zoom sequence.

## Storage and processing

The [environmental pipeline](PIPELINE.md) retains provider payloads, checksums, fetch times and original array indices. Silver accepts the first valid value at each source, zone and hour. A Gold value can be traced back to those accepted inputs. The separate neighbourhood archive stores multiple editions. Current weather lookups and the bus-speed cache are transient.

The [forecast experiment](MODEL_CARD.md) and [scenario engine](SIMULATION_METHODOLOGY.md) share generated corridor data. Their outputs, user preferences, copilot turns and private reports are persisted. Copilot answers use a fixed set of read-only analytical queries. Account-scoped functions store the result and its evidence link.

Street routing reads a local graph built from map tiles, separately from the PostGIS study cells. Geometry exchange uses WGS84. The study calculates clipped road lengths in EPSG:32643. Street matching uses a local metre approximation with distance and direction checks. The API holds bounded path caches and a separate short-lived speed index. [Traffic methodology](TRAFFIC.md) describes the matching thresholds and limitations.

## Startup

[Compose](DEPLOYMENT.md) starts the database, waits for migrations and then runs the API and two workers. Nginx serves the built frontend and proxies API requests. The [database guide](DATABASE.md) covers credentials, migrations, backups and restoration.
