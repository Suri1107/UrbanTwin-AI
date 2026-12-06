# Spatial database operations

## Start the database-backed workspace

From the checkout root, use Python 3 and Docker Compose v2:

```sh
python scripts/configure_database.py
docker compose up --build -d --wait
```

The first command generates separate administrator and reader passwords in the ignored root `.env`. Rerunning it preserves existing values. Keep that file with the corresponding database volume. Reinitializing client passwords alone does not rotate PostgreSQL login credentials.

Compose starts PostgreSQL 17 with PostGIS 3.7 and a named data volume. Its initialization script creates the login `urbantwin_reader`. A one-shot service applies Alembic revisions and seeds reference data in a transaction. The API uses the reader login. Only the migrator receives the database administrator password. The PostgreSQL server also receives initialization credentials. Local ports default to 55432 for PostgreSQL, 8000 for FastAPI and 5173 for the workspace.

Open the workspace and scroll to **Study network**. Inspect the same numbers at `GET /api/v1/zones`. Run `docker compose down` to stop services while retaining the named volume.

## Develop or run migrations separately

Start just the database with `docker compose up -d --wait db`. Run `docker compose run --rm --build migrate` for the same upgrade and seed as full startup. The migration and seed acquire separate transaction-scoped advisory locks. The seed uses stable primary keys and leaves existing records intact on replay.

For the native Python API on Windows, install the locked dependencies as described in [setup](SETUP.md). From the root:

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
.\.venv\Scripts\python -m alembic -c backend/alembic.ini upgrade head
Push-Location backend
..\.venv\Scripts\python -m app.seed
..\.venv\Scripts\python -m app.pipeline demo
Pop-Location
. ./scripts/Use-LocalDatabase.ps1 -Role reader
.\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

The helper sets connection variables for this shell. On other platforms use `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`, or a `postgresql+psycopg://` URL in `DATABASE_URL`. The latter takes precedence. Use the administrator connection for migration and the reader connection for the web service. Custom installations should create the login `urbantwin_reader` before migration, and give the migration account permission to create the PostGIS extension and schema. The migrations grant the web login read access to city and pipeline evidence and execute access to account functions. Revision 0003 also requires the pgcrypto extension from the matching PostgreSQL distribution. Direct access to the user, preference and session tables is restricted to the owner.

This Windows checkout also has a private native cluster under `.local/pgdata` and portable binaries under `.local/pgsql`. These directories are machine-local. To restart it after a reboot, set `$env:PROJ_DATA=(Resolve-Path '.local/pgsql/share/contrib/postgis-3.7/proj').Path` and run `.local/pgsql/bin/pg_ctl.exe -D .local/pgdata -l .local/pgdata/server.log -o '-h 127.0.0.1 -p 55432' -w start`. Use `.local/pgsql/bin/pg_ctl.exe -D .local/pgdata -w stop` for a clean shutdown. Use one database service per host port.

## Backup and restore

The following commands run inside the database container and work from PowerShell or Bash. Use a new filename and a fresh destination database for each backup and restore. The custom-format backup includes spatial data, constraints, indexes, grants and the Alembic revision. Store the copied backup outside the container before removing the container.

```sh
docker compose exec -T db pg_dump -U postgres -Fc --no-owner -f /tmp/urbantwin-m2.pgdump urbantwin
docker compose cp db:/tmp/urbantwin-m2.pgdump ./urbantwin-m2.pgdump
docker compose exec -T db createdb -U postgres -T template0 urbantwin_restore_m2
docker compose cp ./urbantwin-m2.pgdump db:/tmp/restore-m2.pgdump
docker compose exec -T db pg_restore -U postgres --single-transaction --exit-on-error --no-owner -d urbantwin_restore_m2 /tmp/restore-m2.pgdump
docker compose exec -T db psql -U postgres -d urbantwin_restore_m2 -c "SELECT * FROM urban.zone_network ORDER BY id"
```

A fresh destination cluster needs compatible PostGIS binaries and the original grantee roles. PostgreSQL database archives exclude cluster-level login credentials. Keep private backups separate from Git. For native operation use the same pg_dump/createdb/pg_restore commands with the local binaries and the admin environment from the helper.

## Acceptance checks

Run `URBANTWIN_SPATIAL_TESTS=1` with the owner connection to a **development** database, then `python -m pytest backend -q`. Mutating test cases roll back their transactions. The spatial-plan test disables sequential scans inside one transaction to verify that PostgreSQL can use the GiST index for a point lookup. On two rows its default planner may prefer a sequential scan.

CI also runs `bash scripts/verify_database.sh` against its isolated Compose project. It fingerprints the revision, source metadata, dataset, EWKB geometries and calculated summaries, reruns the migrator, restarts PostgreSQL, restores a custom-format backup into a new database and compares all fingerprints. The API suite checks the read-only grants. Browser tests run on ports 5180 and 8110.

## Schema and relationships

```mermaid
erDiagram
    DATA_SOURCES ||--o{ SPATIAL_DATASETS : supplies
    SPATIAL_DATASETS ||--o{ ZONES : versions
    SPATIAL_DATASETS ||--o{ ROAD_NODES : versions
    ROAD_NODES ||--o{ ROAD_SEGMENTS : connects
    ZONES ||--o{ SENSORS : contains
    SENSORS ||--o{ SENSOR_READINGS : records
    DATA_SOURCES ||--o{ PIPELINE_RUNS : feeds
    PIPELINE_RUNS ||--o{ QUALITY_RESULTS : produces
    USERS ||--o{ SIMULATION_SCENARIOS : owns
    SIMULATION_SCENARIOS ||--o{ SIMULATION_EXECUTIONS : configures
    SIMULATION_EXECUTIONS ||--o| SIMULATION_RESULTS : produces
```

The full schema, including foreign keys, checks and unique constraints, is recorded in the [initial revision](../backend/migrations/versions/0001_spatial_foundation.sql).
