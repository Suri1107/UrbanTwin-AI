# Project status

Updated 5 December 2026. Milestones 1 and 2 implement the foundation and spatial persistence. Milestones 3–15 remain open. The [roadmap](ROADMAP.md) lists each acceptance check.

## Foundation evidence

| Check | Result |
| --- | --- |
| Official repository | Cloned main at ca7d5a9 and preserved its original README commit |
| Environment | Windows, Git 2.56.1, Python 3.12.10, Node 24.22.3, npm 11.6.2 via temporary CLI |
| API and dependencies | Five Pytest tests passed and pip check passed |
| Web workspace | TypeScript and Vite production build passed |
| Browser integration | Four Playwright tests passed locally using Edge, including a 375 px viewport and API recovery |
| Data provenance | Three source definitions, zero ingestion runs, null last-ingestion timestamps |
| Containers | Compose build and boundary smoke checks configured in GitHub Actions. Docker and PostgreSQL are unavailable on the development machine. |

## Next milestone

On 6 December 2026 the workspace gained an interactive OpenStreetMap street map of central Bengaluru. The browser loads the hosted map without a key. The PostGIS study network remains a separately labelled synthetic dataset.

Implement Bronze/Silver/Gold ingestion, validation, idempotent incremental loads, quarantine and execution logs.

## Milestone 2 evidence

- Migrated a fresh PostgreSQL 17.12 database with PostGIS 3.7 to revision `0001_spatial`. The `urban` schema has 24 tables and one zone-network view.
- Seeded two synthetic study cells, four nodes and four directed roads. East contains 2,006.20 m of road and West contains 2,006.19 m. Crossing segments contribute clipped lengths to each cell.
- Passed 17 backend tests and four Edge browser tests. Checks cover storage constraints, read-only grants, index eligibility, spatial join correctness, outage behavior and frontend/backend integration.
- Replayed migration and seeding, restarted the local PostgreSQL process, and restored a custom-format backup into a new database. The schema revision, fixture data and derived summaries matched throughout.
- Compose provides a named data volume and a separate migration service. [Database setup and recovery](docs/DATABASE.md).

Use the [latest foundation workflow](../../actions/workflows/foundation.yml) for remote CI evidence. See [setup](docs/SETUP.md) for local commands and [limitations](docs/KNOWN_LIMITATIONS.md) for feature boundaries.
