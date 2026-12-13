# Changelog

## 1.0.0 · Bengaluru portfolio release

- Added account-owned simulations, a rule-based city copilot, pipeline monitoring and downloadable reports in PDF, CSV and JSON.
- Added street routing, route-specific weather and mapped vulnerability, BMTC bus observations with coverage indicators, and separate hourly traffic simulations.
- Separated current weather from saved studies and adopted one compact high-density pointer across the workspace.
- Added a clean Compose workflow alongside application tests and a reproducible proxy check from demo sign-in through report isolation. Updated the dashboard gallery, deployment guide and interview walkthrough.

## Predictive analytics

- Added reproducible one-hour synthetic traffic forecasts, versioned model storage, chronological evaluations and residual-based anomaly detection.
- Added a corridor dashboard with hourly comparisons, validation and test scores, peak-period errors and inference for the hour after the study.

## Virtual sensor network

- Added seven persistent virtual instruments, an independent simulation clock and resumable server-sent events.
- Added selectable city map markers, sampling history with gaps, alert and recovery times, and operator-configurable sampling intervals.

## Environment and waterlogging sensitivity

- Added an hourly weather and CAMS air quality archive for five Bengaluru neighbourhoods with original downloads, US AQI, saved editions and offline reading.
- Added hourly charts, a PM2.5 anomaly check and a point map for comparing rainfall and assumed drainage. The city map can use the latest cached temperature when the live lookup fails.

## Traffic intelligence

- Added a four-week seeded Bengaluru traffic scenario with hourly records on 12 corridors, a congestion map, peak comparisons, bottleneck rankings and sector averages.
- Added a synthetic traffic layer to the city map. Each corridor opens its dashboard history.

## Building façade detail

- Added six architectural finishes with framed windows and tinted glass to the Bengaluru map. Individual footprints retain their own colours across zooms. The study map also shows window detail on buildings with known or estimated heights.

## Citywide Bengaluru coverage · 2026-12-07

- Added a local citywide tile archive and neighbourhood-scale 3D map, a city reset, feature inspection and on-demand neighbourhood weather. The study maps remain available under Map coverage.

## Bengaluru geospatial twin · 2026-12-07

- Added a replayable OpenStreetMap import, archived extract hashes and a GeoJSON endpoint for roads, buildings and study zones.
- Added selectable 2D and 3D geometry, building-height provenance, camera and layer controls, and modelled environmental overlays linked to their hourly inputs.

## Command centre · 2026-12-06

- Added protected overview, map, data engineering and preferences sections with desktop and mobile navigation.
- Added daily coverage metrics, links to the selected day’s pipeline evidence, loading states and recovery after a data request fails.

## 0.4.0 · Accounts and interactive charts · 2026-12-06

- Added private accounts, isolated demos, persistent profile preferences and a daily history API backed by Gold summaries.
- Applied a burgundy and cream theme to the overview, account pages and pipeline. Added five chart views, a six-colour plotting palette and keyboard-accessible time selection.

## Dashboard update · 2026-12-06

- Added a rotating concept city with coloured façades, stepped towers and patterned windows. Drag the skyline directly and release to resume its orbit. The dashboard respects reduced-motion preferences and suspends rotation while the model is offscreen.
- Added an interactive hourly profile to the temperature and PM2.5 drill-downs and a direct street-map link from the overview.

## 0.3.0 · Traceable environmental data · 2026-12-06

- Added live and offline ingestion for hourly temperature and PM2.5, exact Bronze snapshots, normalized Silver rows and SQL Gold summaries.
- Added run history, per-rule quarantine, incremental backfill, concurrent replay tests and a dashboard drill-down to source bytes.

## 0.2.0 · Spatial persistence · 2026-12-05

- Added PostgreSQL/PostGIS, a versioned relational and spatial schema, a reproducible synthetic seed and a read-only API role.
- Connected the source registry and study network to persistent storage and added measured per-zone road lengths.
- Added database integration, restart, backup/restore and database-backed browser checks.

## 0.1.0 · Foundation · 2026-12-05

- Added the FastAPI liveness endpoint and typed dataset registry.
- Added a responsive React workspace with source inspection, category filtering, runtime connection state and recovery.
- Added locked dependencies, loopback Docker Compose configuration, API and browser tests, and GitHub Actions checks.
- Documented the 15-day sequence, data credits, architecture, model evaluation and simulator design.
