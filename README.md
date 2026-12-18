# UrbanTwin AI · Bengaluru

[![UrbanTwin verification](https://github.com/Suri1107/UrbanTwin-AI/actions/workflows/foundation.yml/badge.svg?branch=main)](https://github.com/Suri1107/UrbanTwin-AI/actions/workflows/foundation.yml)

**How many journeys lose their route when a corridor closes?** UrbanTwin lets you test that question, inspect the inputs and download the result. Built by Suraj K as a local data engineering and geospatial portfolio project for Bengaluru.

![UrbanTwin Bengaluru workspace with the rotating city model](docs/images/workspace.png)

[Run locally](#run-locally) · [Reproduce the closure](#reproduce-the-closure) · [Architecture](#architecture) · [Verification](#verification) · [Interview guide](docs/INTERVIEW_GUIDE.md)

## Plan a Namma Metro trip

Open [Namma Metro](http://127.0.0.1:5173/workspace?view=metro) in the workspace. Select a coloured line to see its terminals. Choose two stations from the lists or tap stations on the map and use **Start here** and **End here**. The planner highlights the route with the fewest stops. The **Step-by-step directions** table opens automatically. Read each row to find the line and direction, boarding station, exit station, next line and ride time. At an interchange, the next row starts at the station where you get off.

Choose **Start simulation** to watch the trip on the Bengaluru map. **Follow train** centres the moving marker in 3D. Drag the map to explore independently or use **Fit trip** to return to the full route. You can pause, reset, change speed, skip to the next station or drag the timeline. Changing endpoints resets playback. The simulation uses scheduled travel and estimated waits. It does not track live train positions.

After selecting two stations, read the estimated journey time above the directions. It includes scheduled riding time, platform changes and typical connection waits. The clock starts when you board the first train. Initial waiting, delays and station access are excluded.

The planner shows the standard one-way fare in rupees for the entire trip, including line changes. It uses the [station-pair fare table](docs/DATA_SOURCES.md#metro-fares) and excludes card discounts, passes and concessions.

The [public Metro feed](docs/DATA_SOURCES.md#namma-metro) requires no API key. It supplies scheduled routes, with a daily refresh while in use and a local fallback. Train positions and disruptions are outside its coverage.

## Run locally

Use Python 3.12 and Docker Compose v2 in a clean checkout. No paid API or account is required for the seeded demo.

```sh
git clone https://github.com/Suri1107/UrbanTwin-AI.git
cd UrbanTwin-AI
python scripts/configure_database.py
docker compose up --build -d --wait
python scripts/verify_release.py
```

Open [UrbanTwin](http://127.0.0.1:5173/) and select **Sign in as user**, **Sign in as admin** or **Create account**. New registrations receive user access. Only the [provisioned owner](docs/DATABASE.md#owner-dashboard) can enter the admin dashboard. The public [City overview](http://127.0.0.1:5173/city) is available without signing in.

Select **Try a demo** for a temporary workspace. The verifier creates two temporary demo accounts and signs them out. Your browser starts its own session. Stop with `docker compose down` to keep the database volume.

The seeded study works without the optional citywide road archive. To use the street planner, [build the map and road indexes](docs/TRAFFIC.md#install-local-routing). [Deployment and recovery](docs/DEPLOYMENT.md) · [Native Windows, Linux and macOS setup](docs/SETUP.md) · [API explorer](http://127.0.0.1:5173/api/docs) · [OpenAPI JSON](http://127.0.0.1:5173/api/openapi.json)

## Reproduce the closure

1. Open **Simulation lab**. Choose **Road closure**, **Indiranagar → Whitefield** and **4 December 2026**. Select **Run and save scenario** and inspect 18:00 IST.
2. The seeded network routes 14,968 of 16,778 trips. The remaining **1,810** have no path on the 12-corridor graph. Mean travel time falls because unreachable trips leave the average. That drop alone cannot establish an improvement.
3. In **City copilot**, select **Summarize my latest simulation.** Follow its citation to the saved run. Ask **What about 09:00?** and **Compare with the baseline** to [follow the same study](docs/COPILOT.md). In **Reports**, generate a snapshot and compare its JSON, CSV and PDF exports.

[View the simulation](docs/images/closure.png) · [View the cited answer](docs/images/copilot.png) · [View the report downloads](docs/images/reports.png) · [Assignment model and assumptions](docs/SIMULATION_METHODOLOGY.md)

![City copilot cites a saved closure with 1,810 unreachable trips](docs/images/copilot.png)

## Inspect a route

Choose two map pins, locality names or coordinates in **Traffic intelligence**. Bidirectional Dijkstra finds the shortest connected path. The planner also compares simulated travel times and seeks a distinct alternative. Select a coloured section to inspect the affected distance.

![Kengeri to Jayanagar simulated at 20:00 IST with red, amber and green sections and two flood vulnerability markers](docs/images/route.png)

*Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via OpenFreeMap and OpenMapTiles. This screenshot uses the 20:00 simulation. Blue circles show historical flood vulnerability.*

**Now · IST** uses recent [BMTC bus speeds via Reclaim City](docs/TRAFFIC.md#current-bengaluru-observations) on matched stretches. Grey means unknown. Bus stops affect those speeds. Local car times are simulated. An optional TomTom account key enables a separate provider check. Flooding and road safety are unverified. [Traffic method and coverage](docs/TRAFFIC.md)

## Trace the data

| Workspace | What to inspect | Evidence |
| --- | --- | --- |
| Overview and Data engineering | Select the 4 December temperature mean. The 24 accepted model hours sum to 548.2, giving 22.84 °C after rounding. Inspect the checksum, original JSON and hourly records. | [Lineage and replay](docs/PIPELINE.md) |
| City map | Explore the 3D map or inspect the study cells. PostGIS clips geometry before computing lengths in metres. Estimated building heights retain their provenance. | [Map sources](docs/DATA_SOURCES.md) · [3D view](docs/images/bengaluru-whitefield.png) |
| Environment | Compare current model estimates with the five saved study locations. Check the grid, time in IST, precipitation probability and amount separately. | [Sources and waterlogging assumptions](docs/ENVIRONMENT.md) |
| Sensor network | Follow seven virtual devices, simulated faults and resumable server-sent events. | [Sensor clock](docs/SENSORS.md) |
| Predictive analytics | Compare one-hour demand forecasts with previous-hour, weekly and trailing-profile baselines. | [Model card](docs/MODEL_CARD.md) · [Forecast chart](docs/images/forecast-demand.png) |

![Pipeline evidence for the 4 December temperature mean](docs/images/pipeline-evidence.png)

**Forecast result.** The study contains 8,064 synthetic corridor-hours. On the last 2,016, the trailing profile scored 24.449 vehicles/hour mean absolute error and the fitted correction scored 24.455. The simpler profile performed slightly better. These scores describe generated demand only.

## Architecture

```mermaid
flowchart LR
    UI[React and TypeScript] --> Proxy[Vite or Nginx]
    Proxy --> API[FastAPI]
    API --> DB[(PostgreSQL 17 and PostGIS 3.7)]
    API --> Roads[Local directed street graph]
    API --> Current[Weather and recent bus speeds]
    Workers[Environment and virtual sensor workers] --> DB
    Jobs[Alembic, seed, ingestion and training] --> DB
    DB --> Snapshots[Account-owned simulations and reports]
```

The application uses Python 3.12, SQLAlchemy, Alembic, React, TypeScript, MapLibre GL JS and Vite. [System and data engineering diagrams](docs/ARCHITECTURE.md) · [Data dictionary](docs/DATA_DICTIONARY.md) · [Dataset credits](docs/DATA_SOURCES.md)

## Verification

On 13 December 2026 the local release build passed **74 Python tests with PostGIS** and **26 Edge browser tests**. TypeScript, ESLint, Prettier and the production build passed. The [workflow](.github/workflows/foundation.yml) separates application tests from a fresh Compose installation, proxied demo, stream reconnection and database restore. [Repeat the tests](docs/SETUP.md#verification) · [Acceptance record](PROJECT_STATUS.md)

## Security and scope

Keep the generated `.env` private and retain it with the corresponding database. Services bind to loopback. The API uses a restricted database login, HTTP-only sessions and account-scoped operations. The public map, weather and bus feeds require connectivity. The seeded study can be demonstrated offline after installation. [Limitations](docs/KNOWN_LIMITATIONS.md) · [Backup and restore](docs/DATABASE.md)

Future work includes evaluating forecasts against licensed observations, validating route matches across parallel roads and flyovers, and reducing the MapLibre download size. [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)
