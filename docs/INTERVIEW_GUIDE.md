# Explaining UrbanTwin AI

## A 45-second introduction

I built UrbanTwin AI so someone exploring Bengaluru could trace a dashboard number to its source and test what changes when a road closes. I used PostgreSQL and PostGIS for spatial data and reproducible studies, FastAPI for the application, and React and MapLibre for the interface. The workspace distinguishes weather models, bus observations, virtual devices and synthetic traffic. In a demo I can follow a temperature mean back to its original download, close a corridor, and verify the result in a saved report.

## A three-minute demonstration

1. **Trace one number.** In Data engineering, open the 4 December 2026 temperature mean. Divide 548.2 by 24 and round to 22.84 °C. Open an hourly record and follow its array index and source checksum to the download. Explain why a partial day must show its accepted hour count.
2. **Run a counterfactual.** In Simulation lab, close Indiranagar → Whitefield for 4 December and inspect 18:00 IST. Of 16,778 synthetic trips, 14,968 retain a path and 1,810 become unreachable. Mean routed time falls from 33.76 to 30.56 minutes because the measured population changed. Always show unreachable demand beside the average.
3. **Verify the handoff.** Ask City copilot to summarize the latest simulation. Follow the saved-run link. Generate a report and find that same URL in its JSON. Explain why another account should receive a 404 when it requests the private export.

## Questions worth practising

### Why this architecture?

A modular FastAPI service lets the application share validation and transaction boundaries. PostgreSQL holds source records, reporting views and account state. PostGIS can clip geometries near the data. React and TypeScript handle interactive filters, while MapLibre draws only visible map tiles. Separate worker processes keep recurring downloads and the sensor clock out of page requests.

### What happens if a download arrives twice?

Bronze preserves the original bytes, SHA-256 checksum and fetch time. Silver validates records, identifies duplicate hours and quarantines invalid or conflicting input. Gold aggregates accepted records into auditable daily values. Replaying the same input should leave accepted-hour counts unchanged. A later backfill can add missing hours. See [pipeline evidence](PIPELINE.md).

### How do you avoid double-counting a road?

A road crossing a boundary can legitimately intersect two cells. Use indexed spatial predicates to find candidates, intersect each geometry with the cell and measure the clipped segments in EPSG:32643. Counting a road once in each cell answers a different question from summing citywide unique roads.

### How does the street planner differ from the simulation?

The citywide planner snaps two pins to a directed street graph and uses bidirectional Dijkstra for shortest distance and estimated travel time. It can show recent BMTC bus speeds along matching stretches. The 12-corridor lab instead assigns a fixed synthetic demand in four increments and recomputes travel costs between increments. A simulated closure says what happened in that graph only.

### How did you evaluate forecasting?

Use one-hour forecasts and split all corridors chronologically. Fit on 2,880 corridor-hours, select depth on 1,152 validation hours and evaluate once on the final 2,016. The trailing profile achieved a test MAE of 24.449 vehicles/hour. The fitted correction scored 24.455. Validation selected a depth-zero tree. I would keep the simpler profile for this dataset and test on independent counts before claiming real-world accuracy. See the [model card](MODEL_CARD.md).

### What was the hardest data-quality issue?

A single sector average gave whole trips the same colour. I separated observed bus speeds from simulated car times. The current layer filters stale records and matches by distance and direction to avoid borrowing opposite-lane speeds. Grey stretches show missing evidence. Adjacent service roads and flyovers can still confuse a geometric match.

### How do you test persistence and privacy?

Use an isolated database, save a scenario and report, restart the API, then verify the same record IDs and exports. Repeat with a separate temporary PostgreSQL restart. Verify a second user cannot access the report and a signed-out session receives a 401. The clean Compose job also compares a restored spatial fingerprint with the source.

## Résumé entry

**UrbanTwin AI | Python, FastAPI, PostgreSQL/PostGIS, React, TypeScript, MapLibre, Docker**

- Built a Bengaluru data pipeline with SHA-256 lineage, hourly validation, exception handling and clickable daily aggregates for weather and air quality.
- Implemented bidirectional Dijkstra on a local street graph indexed to 540,070 connected vertices and 1,120,924 directed edges in the tested map edition. Added direction-aware matching for observed bus speeds.
- Evaluated one-hour demand forecasts on 2,016 held-out synthetic corridor-hours and built replayable scenario reports with account-scoped PDF, CSV and JSON exports.

Use the [verification record](../PROJECT_STATUS.md) for the exact map edition and test environment. Keep the words “synthetic” and “observed bus speeds” when discussing results.
