# Explaining UrbanTwin AI

**Problem.** A city dashboard can make modelled, measured and synthetic data look equally authoritative. This project starts by recording where each input comes from and whether any data has arrived.

**Demonstrate the current build.** Start both services. Inspect the street-network source and its licence. Filter to weather and explain numerical model provenance. Stop the API, press Refresh and observe the unavailable state. Restart the API and refresh again. Open the API schema to show the same data contract used by the frontend.

**Explain the engineering choices.** A modular monolith keeps routing, validation and future transactional writes in one deployment. A same-origin proxy makes native development and container access use the same API paths. The typed registry catches malformed entries during startup. Playwright exercises a built frontend talking to a running API.

**Show where the design changed.** The Windows browser smoke test initially timed out because the preview server and test client used different loopback addresses. Explicitly binding both to IPv4 made the integration reproducible.

**Explain upcoming work.** Use the architecture diagram to trace a future provider response from raw Bronze through cleaned Silver to indexed spatial aggregates. Refer to the model card for temporal split boundaries and leakage prevention, and to the simulator design for unreachable trips and capacity assumptions. Present those as planned milestones until the matching acceptance checks pass.

**Demonstrate spatial persistence.** Explain why a crossing road counts in two cells and why its length is clipped before summing. Open the zone-network view, show the EPSG:32643 measurement in metres and identify the synthetic dataset version. Describe the restart and backup/restore check that compares both stored geometries and derived totals.

**Resume wording:** Built a Bengaluru digital twin foundation with a 24-table PostgreSQL/PostGIS schema, versioned migrations, spatially indexed network queries and backup/restore verification. Tested the integrated FastAPI and React workspace with 17 backend and four browser checks.
