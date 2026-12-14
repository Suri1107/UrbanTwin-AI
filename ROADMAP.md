# UrbanTwin AI roadmap

## Phase 1 · Local MVP

Each row is a target development day. A milestone earns completion through its acceptance check. PROJECT_STATUS.md records actual progress. Dependencies follow the sequence below.

| Day | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 | Repository, architecture, toolchain and foundation | Clone cleanly, run API and browser suites, build frontend, verify GitHub commit |
| 2 | PostgreSQL/PostGIS persistence | Migrate an empty database, seed zones/nodes/roads, spatial join and index checks, backup and restore a disposable database |
| 3 | Ingestion and medallion pipeline | Replay a batch twice with stable counts, quarantine invalid records and persist run statistics |
| 4 | Authentication and core analytics API | Sign up, sign in and out, rate-limit requests, check ownership and preferences after restart |
| 5 | Command center and welcome screen | Protected responsive navigation, loading, failure and empty states |
| 6 | Geospatial twin | Inspect licensed geometry, select roads and zones, test pitch/extrusions, attribution and 2D fallback |
| 7 | Traffic intelligence | Seeded road-level demand and speed, historical filters and peak-hour comparisons |
| 8 | Weather, environment and experimental waterlogging | Ingest cached model fields, preserve units/US AQI, exercise offline fallback and rainfall sensitivity |
| 9 | Virtual IoT | Persist sensor readings, stream events and exercise offline/fault alerts |
| 10 | Forecasting and anomaly detection | Evaluate a baseline and a trained model on chronological splits and reproduce measured metrics |
| 11 | Simulation lab | **Complete.** Replayable closure, demand, rainfall and capacity scenarios; compare baseline, routed and unreachable hourly trips; account-owned saves and JSON export. |
| 12 | City copilot | Ground answers in timestamped read-only queries, persist conversation history and handle missing data |
| 13 | Pipeline monitoring and reports | **Complete locally.** Inspect actual jobs and export timestamped CSV, JSON and PDF with provenance |
| 14 | Integrated QA | **Complete locally.** Session boundaries, isolated API and database restarts, offline simulation through report download and responsive flows. |
| 15 | Release | Clean Compose startup, passing CI, screenshots, measured portfolio claims, verified remote commit and release tag |

The [1.0.0 deployment guide](docs/DEPLOYMENT.md) defines the clean-start check. The release tag identifies the accepted commit once both CI jobs pass. [Release evidence](PROJECT_STATUS.md#milestone-15--release-100) records local results and how to verify the remote version.

## Phase 2 · Website completion

Keep the website local through milestones 16–19. The proposed sequence puts public deployment last. Preserve the offline demo throughout.

| Milestone | Focus | How to verify it |
| --- | --- | --- |
| 16 | [Route traffic and alternatives · complete](PROJECT_STATUS.md#milestone-16--traffic-and-alternatives) | Compare both directions on several Bengaluru trips. Check that colours, coverage, timestamps and alternative routes agree with the available source. Keep the public bus feed as the default. Verify live car traffic separately if an authorised source becomes available. |
| 17 | [Weather and flood information · complete](PROJECT_STATUS.md#milestone-17--weather-and-flood-information) | Check neighbourhood readings, units and IST timestamps against the provider. Distinguish current readings, archived forecasts and mapped flood vulnerability. Test missing data. |
| 18 | [Conversational city copilot · complete](PROJECT_STATUS.md#milestone-18--conversational-city-copilot) | Check that follow-up questions use the correct saved study, link to evidence and respect account boundaries. Keep the offline query option. |
| 19 | [3D performance and final website review · complete](PROJECT_STATUS.md#milestone-19--website-review-and-3d-performance) | Measure map loading and interaction, check all 11 tabs on desktop and mobile, and repeat the sign-in to report walkthrough. Fix outstanding issues and rerun the release checks. |
| 20 | Public deployment | After the website review and hosting approval, deploy the tested revision and verify HTTPS, sign-in, map access, report downloads and recovery. |
