# Project status

Updated 5 December 2026. The first milestone implements the repository and development foundation. Milestones 2–15 remain open. The [roadmap](ROADMAP.md) lists each acceptance check.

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

Introduce a local PostGIS database, Alembic migration, schema constraints and spatial indexes. Seed a small reproducible study area. Check clean migration, spatial join correctness, idempotent seed, restart persistence and isolated backup/restore before moving on to ETL.

Use the [latest foundation workflow](../../actions/workflows/foundation.yml) for remote CI evidence. See [setup](docs/SETUP.md) for local commands and [limitations](docs/KNOWN_LIMITATIONS.md) for feature boundaries.
