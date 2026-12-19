# Spatial database operations

## Owner dashboard

On a migrated local installation, open [UrbanTwin](http://127.0.0.1:5173/),
enter the registered owner's credentials and select **Sign in as admin**.
A session issued before the grant must sign
out and back in. The user workspace shows the owner a link to the console.
The default registered workspace has eight main tabs. City studies opens
the existing research tools, which retain their per-account permissions.
Demo sessions keep the full research menu.

Migration `0012_activity` creates an empty singleton `accounts.owner` table.
There is no first-signup privilege. Provision only after independently verifying
the intended registered ID. From a trusted local database administrator's
`psql` session, this prompts for the numeric ID and refuses demo records.
An existing grant blocks a second insertion.

```sql
\prompt 'Verified registered user ID ' owner_id
INSERT INTO accounts.owner(user_id)
SELECT id FROM urban.users
WHERE id = :'owner_id'::bigint AND demo_until IS NULL;
```

FastAPI and the PostgreSQL function both check the active session. The web
role cannot issue grants or read the private tables directly. Account emails
come from `urban.users` when an owner requests the directory or history.
Existing salted password hashes stay in the authentication system. No account
or activity tables are included in the Supabase city mirror.

Tab views count authenticated workspace page loads, including reloads.
The browser can report only named tabs, trip plans and place selections.
The backend records successful account actions, route calculations, simulation
saves, copilot answers and report creation and export. Event rows contain
an ID, account reference, timestamp, action and optional tab. Demo references
are null. Sign-ins exclude new accounts and demos. Active accounts have one
or more events in the selected Bengaluru calendar period.

History is limited to 7, 30 or 90 IST calendar days. On each new event the
database removes up to 500 rows older than 90 days. With no writes, expired
rows can remain on disk until the next event. Deleting a registered account
cascades to its events. An offline browser, rate limiting or a failed write
can miss activity. These counts are usage estimates. Demo totals, when
enabled, also include local browser tests. No history is reconstructed for
the period before installation.

## Private Supabase city dashboard

The native Windows installation can mirror the twelve city datasets to an existing
Supabase project. Local PostgreSQL remains authoritative. The FastAPI lifespan
starts a background worker for the configured local reader. The worker checks
for changes on startup and 60 seconds after each attempt. The browser never
connects to Postgres. Closing the browser leaves the worker running. Stopping
the API or sleeping the laptop pauses it until the API can run again.

In Supabase, open **Table Editor**, choose the **urbantwin** schema and select
**dashboard**. Refresh the table to see `row_count` and `synced_at_ist`.
The sync time describes the most recent successful copy. For data freshness
check the model hour, observation time, edition or download time on the dataset.
The simulation clock, synthetic corridors and experimental predictions keep their
original provenance. Provider lookups that remain in memory are excluded.

### Configuration on the prepared laptop

- The local owner installed [city_sync_views.sql](../scripts/city_sync_views.sql)
  after the app migrations. Each view selects specific city fields. Account data,
  sessions, chats, user scenarios, saved reports and provider credentials stay local.
- The remote database has PostGIS in `extensions`, twelve matching tables with
  primary keys and a summary table with one row per dataset. The dedicated
  `urbantwin_sync` login has schema usage and row policies for select, insert and
  update on those datasets. On the summary it can read and update only the
  counts and sync timestamps. It has no delete or administration grants.
- The native reader setup uses ignored files under `.local`. The project reference
  and session pooler host are in `city-sync.json`, the Supabase root certificate
  in `supabase-ca.crt` and the generated login in `sync-login.dpapi` protected by
  the current Windows account. The client checks both the certificate chain and
  hostname with `verify-full`. Keep these files out of Git. A different computer
  needs its own setup. Compose and test databases do not opt in by default.

To start the configured API after the local database is running, use a dedicated
PowerShell window from the checkout root.

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role reader
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

The environment and sensor producers still run independently. Start each in a
separate terminal with the environment role as described in the setup guides.
If the project is offline the app continues working locally. A failed copy rolls
back, logs the error class and retries. Each scan reads a consistent snapshot,
hashes ordered pages and upserts only changed pages. A process restart rechecks
all pages using the same primary keys. A sync never removes old cloud records,
so cloud counts can exceed local counts after local retention or a restore.
To pause the mirror, move `.local/city-sync.json` out of the way and restart
the API from a fresh reader shell.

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

This Windows checkout also has a private native cluster under `.local/pgdata` and portable binaries under `.local/pgsql`. These directories are machine-local. To restart it after a reboot, set `$env:PROJ_DATA=(Resolve-Path '.local/pgsql/share/contrib/postgis-3.7/proj').Path` and run `.local/pgsql/bin/pg_ctl.exe -D .local/pgdata -l .local/postgres.log -o '-h 127.0.0.1 -p 55432' -w start`. Use `.local/pgsql/bin/pg_ctl.exe -D .local/pgdata -w stop` for a clean shutdown. Use one database service per host port.

## Backup and restore

### Windows local installation

From the repository root with PostgreSQL running, run `pwsh -NoProfile -File scripts/Backup-LocalDatabase.ps1`.
Each run writes to a new Windows user-restricted folder under `.local/backups`.
Treat the archive as private. It includes account records and password hashes.
Sessions and temporary login counters are excluded. A successful restore check
produces `verified.sha256` after comparing persistent table contents with the
same exported snapshot used by pg_dump and checking private table permissions.

After a reboot, run `pwsh -NoProfile -File scripts/Start-Local.ps1` to start the
site and its backup worker. The worker checks the newest marked archive on
startup and hourly. A missing archive, failed verification, SHA-256 mismatch
or verification at least 24 hours old triggers a new backup in a fresh folder.
The worker retries failures hourly and preserves previous archives.
The owner can review the checksum, table count, failure time and heartbeat in
[Backup & recovery](http://127.0.0.1:5173/admin?view=backup).
The checksum detects accidental damage. Only restore trusted local archives.
The worker needs the local database running. There is no automatic pruning
or off-device copy. Monitor free disk space. Map archives, environment files
and cluster roles must be preserved separately.

For recovery, match the archive's SHA256 using `Get-FileHash` against
`verified.sha256`, then restore into a new database. Use a fresh name
for every attempt. Keep the production database intact.

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
$archive = Read-Host 'Path of verified urbantwin.pgdump'
$marker = Join-Path (Split-Path $archive) 'verified.sha256'
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256 -ErrorAction Stop).Hash
if ((Get-Content -LiteralPath $marker -Raw -ErrorAction Stop).Trim() -ne "$hash  urbantwin.pgdump") { throw 'Checksum mismatch' }
$target = 'recovery_' + [Guid]::NewGuid().ToString('N')
& ./.local/pgsql/bin/createdb.exe -T template0 $target
if ($LASTEXITCODE -ne 0) { throw 'Creation failed' }
& ./.local/pgsql/bin/pg_restore.exe --single-transaction --exit-on-error -d $target $archive
if ($LASTEXITCODE -ne 0) { throw 'Restore failed' }
& ./.local/pgsql/bin/psql.exe -X -d $target -c "SELECT version_num FROM public.alembic_version"
```

### Container installation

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

### Visit calendar

Revision 0016_calendar retains only date, tab, demo flag and visit count for expiring views in accounts.visit_days. The owner-only calendar combines these aggregates with retained events for the most recent 365 Bengaluru dates. Cleanup removes older totals on activity deletion. This does not recover events deleted before installation.
