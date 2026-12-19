# Deploy UrbanTwin

## Free hosted setup

1. Use a new empty Mumbai Supabase project with the Data API disabled. Keep the existing city mirror and local accounts separate. Run `python backend/bootstrap_web.py` once in a temporary process with WEB_PROJECT (project ref), WEB_POOLER (session hostname), WEB_ADMIN (new database password) and WEB_READER (new restricted password) supplied privately. Keep secrets out of shell history. This creates the reader, runs migrations and seeds the catalog and sample data in one transaction. It refuses an existing reader or schema. A failed reader check after commit requires checking the role separately. Never reset an existing database to rerun this script.
2. Import render.yaml as a Render Blueprint. Supply the session pooler PGHOST, PGUSER (urbantwin_reader followed by a dot and the project ref) and the new reader PGPASSWORD in Render. Never use the migration password here. Verify /api/v1/ready returns 200.
3. In Vercel use frontend as the project root. The first rewrite in frontend/vercel.json points to the public Render API. Update its destination if the service hostname changes. URBANTWIN_API_ORIGIN only affects local Vite. Test sign-up, session persistence, admin denial and logout over the public URL with a fresh test account.
4. The default Docker build downloads the [public city bundle](https://github.com/Suri1107/UrbanTwin-AI/releases/tag/bengaluru-data-20261122-v1). The installer checks the archive digest, original sources and expected coverage before the image can ship. Keep the release available. For a new edition update the URL, digest and expected counts in app/install_city.py together. Compose targets the local stage and still uses the local map volume.
5. Deploy the tested commit manually on Render. Check /api/v1/city/tiles/places, /api/v1/city/tiles/venues and /api/v1/city/metro through the frontend domain. Test walking and driving routes. The snapshot survives cold starts. Metro refreshes can write to its own directory. The Blueprint runs only the API. Background workers, personal records, backups, secrets and owner access do not transfer automatically.

The bundled public [Supabase CA certificate](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) is for hostname verification. Refresh it before April 2021's root expires in April 2031 or when the provider rotates certificates.

## Local deployment

Version 1.0.0 is a local portfolio release. The six Compose services listen on the local machine or their private Compose network. No public deployment is required.

## First start

Use a clean checkout, Python 3.12 and Docker Compose v2 with the Docker engine running. Start in the repository root. Initial image pulls and dependency downloads need internet access.

```sh
python scripts/configure_database.py
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps --all
python scripts/verify_release.py
```

The credential script fills missing passwords in the ignored root `.env`. It preserves existing values. Keep the file private. The named PostgreSQL volume and its credentials belong together.

| Service | Expected state | Responsibility |
| --- | --- | --- |
| db | Healthy | PostgreSQL 17, PostGIS 3.7 and the named volume |
| migrate | Exited with code 0 | Apply Alembic revisions, seed the study, replay the archived day, train forecasts and provision the worker |
| api | Healthy | FastAPI under the restricted reader login |
| environment-refresh | Running | Refresh modelled weather and air quality when providers are reachable |
| virtual-sensors | Running | Advance seven synthetic instruments |
| web | Running | Nginx serves React and forwards API requests |

Open [the dashboard](http://127.0.0.1:5173/workspace), [health](http://127.0.0.1:5173/api/v1/health) or [the API schema](http://127.0.0.1:5173/api/openapi.json). The verifier uses the web port and standard Python library. It checks the health version against the frontend manifest, runs a synthetic closure, verifies a saved answer, compares JSON and CSV content, checks the PDF envelope and confirms access is denied after sign-out and from another account. It creates two expiring demo accounts. Run it once per acceptance check to avoid consuming the demo rate limit.

### When native services are already running

Use the [native setup](SETUP.md) for the existing workspace. Compose creates its own database volume. It does not import a native database. For a parallel test, use a separate checkout and set `WEB_PORT=5174`, `API_PORT=8001` and `DB_PORT=55433` in that checkout's `.env` before startup. Use a distinct Compose project name by setting `COMPOSE_PROJECT_NAME=urbantwin_trial` in the same file. In PowerShell also set `$env:WEB_PORT='5174'` for the verifier and open port 5174 in the browser.

## Demonstration boundaries

- The seeded pipeline day, forecast experiment, synthetic traffic, simulation, copilot and reports can run locally after installation. Follow the [closure walkthrough](../README.md#reproduce-the-closure).
- Citywide routing requires the [local road index](TRAFFIC.md#install-local-routing). The Compose API reads the host's `data/city-map` directory. After indexing, restart the API with `docker compose restart api`. The location index and flood layer are separate imports.
- Recent bus speeds, airport observations and weather updates need network access. Current observations can be missing. The historical study and simulations keep their own timestamps. No third-party key is needed for the default configuration.

## Recovery and upgrades

1. If startup fails, inspect `docker compose ps --all` and `docker compose logs --tail 80 migrate api`. Check port conflicts and keep credentials out of shared diagnostics.
2. If the database is healthy but the API is unavailable, confirm the migration job completed. Correct the underlying error before repeating the startup command.
3. Before upgrading, [back up PostgreSQL and test restoration](DATABASE.md). Preserve the corresponding private environment file and the optional map archive. Check migration compatibility before switching versions.
4. Stop with `docker compose down` to retain the volume. Restart with the first-start command. For rollback, use the previous tested checkout against a compatible schema or restore the earlier backup into a separate database and verify it before switching.

## Release acceptance

The [GitHub Actions workflow](../.github/workflows/foundation.yml) runs application tests and a clean Compose job on separate runners. The latter starts the entire stack from a fresh checkout, checks the proxy, forecast counts, sensor event resume and demo exports, then verifies replay, database restart and restore using the spatial fingerprint. The restart script is reserved for an isolated test project. Compare the passing commit to remote main and attach the release tag to that exact commit.

Public hosting would need a separate security and operations review, HTTPS, production cookie settings, external secret management and a backup policy. The default setup is intended for loopback access.
