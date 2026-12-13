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

## Plan a route and save a report

[Traffic intelligence](http://127.0.0.1:5173/workspace?view=traffic) compares routes between Bengaluru points selected by name, coordinates or map pins. Follow the [road and flood index setup](docs/TRAFFIC.md) to enable local Dijkstra routing. **Now · IST** colours matching route sections using the past hour of [observed BMTC bus speeds](docs/TRAFFIC.md#current-bengaluru-observations) via Reclaim City. Grey means unknown. Local car times and study hours are simulated. A server-side TomTom key enables a separate car traffic check. Each route shows mapped flood vulnerability and saved weather samples where available. Live flooding is unverified.

**Data engineering** shows pipeline counts and feed freshness. **Reports** saves timestamped summaries to your account and downloads the same snapshot as PDF, CSV or JSON. [Monitoring and exports](docs/PIPELINE.md#monitoring-and-exports)

## Explore traffic forecasts

The [City Copilot](http://127.0.0.1:5173/workspace?view=copilot) answers questions from saved Bengaluru studies. Select **Which zone has the highest congestion?** to see the sector with the highest average speed loss, its study time and the traffic source. The assistant uses fixed analytics queries and saves conversations to your account.

Open [Predictive analytics](http://127.0.0.1:5173/workspace?view=predictions) to compare one-hour forecasts with generated traffic for the final study week. Choose a corridor, inspect a flagged hour or compare the fitted model with three simple baselines. [Measured errors and reproducible training instructions](docs/MODEL_CARD.md)

## Monitor virtual sensors

The [virtual sensor network](http://127.0.0.1:5173/workspace?view=sensors) streams seven simulated instruments. Choose **Traffic volume** to explore a counter going offline and recovering. Select **Locate on city map** to open its position in the study area. [Sensor walkthrough and sampling configuration](docs/SENSORS.md)

## Explore weather and air quality

Open the [Environment dashboard](http://127.0.0.1:5173/workspace?view=environment) and choose **Try a demo**. Compare hourly weather and US AQI across five Bengaluru neighbourhoods, or move the rainfall slider to see how much water the assumed drainage can handle in one hour. Each feed links to its original download. [Sources, offline setup and worked scenario](docs/ENVIRONMENT.md)

![Whitefield rainfall scenario with adjustable drainage and five neighbourhood points](docs/images/environment-scenario.png)

## Explore traffic intelligence

The [traffic dashboard](http://127.0.0.1:5173/workspace?view=traffic) lets you compare demand, speed and congestion across 12 schematic Bengaluru corridors. Move the hour slider to see bottlenecks, select a corridor and compare peak hours with the rest of the day. In **City map**, enable **Synthetic traffic** to inspect the latest study-day snapshot. [Traffic study, dates and calculation method](docs/TRAFFIC.md)

Open **Simulation lab** in the workspace to compare the saved baseline with a directed road closure, demand surge, rainfall or capacity improvement. Scrub or play all 24 hours, inspect trips that cannot be routed, and download the account-owned baseline and result as JSON. The network is a reproducible 12-corridor scenario, not a citywide routing engine. [Simulation method and assumptions](docs/SIMULATION_METHODOLOGY.md)

![Simulated speed loss across Bengaluru corridors at 18:00 IST](docs/images/traffic-intelligence.png)

## Explore the geospatial twin

The [city map](http://127.0.0.1:5173/workspace?view=map) opens on **Entire Bengaluru**. Choose **Try a demo** if prompted. Pan anywhere in the city or choose a neighbourhood such as Whitefield, Yelahanka or Kengeri to zoom to its coloured 3D buildings. Click a building or road to inspect it. **Fit entire city** returns to the overview. Click a map point or search a named point in **Locality weather** to request Open-Meteo's current modelled weather for its grid cell. The card displays the provider grid and time in IST. [Index named places after importing the local map](docs/DATA_SOURCES.md#citywide-vector-map).

The citywide renderer streams vector tiles for the visible area. To prepare a local offline copy, run `python -m app.import_city_tiles` from the `backend` directory using the project’s Python environment. The Compose API reads the same host archive. Fresh installations can use the online tile source. [Map and weather sources](docs/DATA_SOURCES.md#citywide-vector-map)

![Whitefield at street level with tinted glass windows, coloured façades and solid roofs](docs/images/bengaluru-whitefield.png)

Neighbourhood shortcuts open at street scale. Zoom in to see coloured cladding, framed glass windows and separate roof finishes. The materials are illustrative. Footprints and display heights come from the map tiles.

### Detailed study map

Under **Map coverage**, select **Both study cells** or an individual cell. Click a road or building, or use **Find a feature** to look up State Central Library. The inspector shows its mapped footprint, height source and OpenStreetMap version. Choose a modelled field to see the latest archived daily value at the West reference point. **Inspect inputs** opens its hourly evidence.

![State Central Library selected on the Bengaluru twin with the modelled temperature overlay](docs/images/geospatial-twin.png)

The study view starts with two synthetic cells and four example roads. After starting Compose, run the following command once to import real geometry for those cells. [Source, coverage and native import instructions](docs/DATA_SOURCES.md#bengaluru-map-extract)

```sh
docker compose run --rm migrate python -m app.map_import --fetch
```

## Trace a number through the pipeline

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
| Geospatial twin | PostGIS serves roads and buildings clipped to the selected extent, building height provenance and daily environmental overlays. |
| Simulation lab | Account-owned, replayable 24-hour baselines and outcomes for four interventions on a 12-corridor synthetic network. |
| City locality weather | Search place labels indexed from a local city-map snapshot or request current modelled weather at any map coordinate. |
| Verification | The backend and browser suites cover spatial clipping, replay, selecting geometry, building extrusion and tracing daily means to their source records. |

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

The proposed data plane uses PostgreSQL/PostGIS for spatial joins and durable application state, with Parquet for reproducible analytical snapshots. The graph simulator and forecasting model consume versioned inputs. Implementation boundaries and evidence requirements are in the [architecture](docs/ARCHITECTURE.md), [model card](docs/MODEL_CARD.md) and [simulation methodology](docs/SIMULATION_METHODOLOGY.md).

## Project records

- [Milestone status](PROJECT_STATUS.md), [15-day roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)
- [Database setup, backup and restoration](docs/DATABASE.md), [dataset credits](docs/DATA_SOURCES.md) and [data dictionary](docs/DATA_DICTIONARY.md)
- [Limitations and security scope](docs/KNOWN_LIMITATIONS.md) and [interview guide](docs/INTERVIEW_GUIDE.md)

The repository contains sample configuration only. Local environment files, raw datasets, generated model weights and dependency directories are ignored.
