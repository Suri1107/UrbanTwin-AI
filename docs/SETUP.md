# Development setup

## Restart an existing native Windows installation

From the repository root, run `pwsh -NoProfile -File scripts/Start-Local.ps1` after a reboot. This assumes the portable cluster, migrations, worker grants, credentials and frontend build are already installed. It starts missing services for the dashboard, API, environment downloads, simulated sensors and daily backups. The reader API resumes city-only sync when configured. No startup task is installed. Rebuild the frontend after edits and restart existing processes to apply code changes.

Check [database readiness](http://127.0.0.1:5173/api/v1/ready) through the dashboard proxy. A 200 confirms the API can query PostGIS and the city catalog. A 503 indicates an unconfigured or unavailable database. The separate `/api/v1/health` endpoint only checks the API process. Check timestamps in `/api/v1/environment` and `/api/v1/sensors` separately. Worker logs are under `.local`.

## Metro Guide navigation

Choose a destination in Metro Guide, select Walking or Vehicle and press Start GPS. Allow location access in the browser. Preview steps shows the route from the station without requesting location. Live navigation starts at the device position and follows the blue dot. The coloured line shows the remaining mapped streets. Switching modes during navigation requests a route from the latest accepted location.

Keep the page open while travelling. Poor fixes can pause progress. If you leave the route, the app can send a new starting point to the backend to recalculate. Stop GPS ends the browser watch and restores the station preview. Mapped routes may end short of an entrance. Check the displayed gap. The local 127.0.0.1 link only works on the computer running the site. A separate phone needs a reachable secure site.

## Owner monitoring

### Performance checks

In Edge, use a fresh profile with browser caching enabled. Load the sign-in page, then request each public endpoint twice through the dashboard proxy. Inspect transferred bytes in the Network panel. The first response for `city/tiles/places`, `city/tiles/venues` and a current `city/metro` can use gzip. A matching ETag permits a 304 with no body. Files are checked on each request by path, file identity, size and timestamps. Publish updates by replacing files atomically. The API retains at most six source files, two decoded metro editions and twelve encoded responses per process. Restarting the API clears those memory caches.

The current metro validity window is checked on every request. Stale and updating metro responses bypass reuse. The environment endpoint queries the database every time and compresses the response on demand. Account and admin responses stay outside these caches. The private dashboard JavaScript loads when a session is established. The map rendering library still loads separately when needed.

### Visit patterns

The [admin insights page](http://127.0.0.1:5173/admin?view=insights) requires database revision `0016_calendar`. Upgrade the database before rolling out the updated API. The owner overview requests `engagement=true` to calculate the charts in the same SQL statement as the totals. The database checks the owner session again inside the aggregate function.

The calendar shows the last 365 Bengaluru dates independently of the dashboard period. Each column is a week starting Monday. Hover, focus or tap a date to inspect its count, or choose a month to see its total within that window. Dates before the earliest available record show no data. The tab and demo filters apply to the calendar. Click **Show hourly** for the original chart.

For hourly analysis and repeat visitors, select 7, 30 or 90 Bengaluru calendar days including today. Use the tab selector to filter the heatmap and repeat-visitor chart. Each cell sums recorded tab views for one weekday and hour across the chosen window. Reloads count. Today is partial, and the busiest slot shows the first maximum if tied. Select a cell or use the arrow keys to inspect it. Hourly CSV exports all 168 counts with dates, tab and demo settings, without account details.

Repeat visitors are registered accounts with tab views on at least two distinct local dates divided by registered accounts with at least one view in the selection. An account visiting multiple tabs on one day still counts once in the all-tabs audience. Anonymous demos can add views to the heatmap only. This chart measures activity within the window, not long-term retention.

### API performance

Sign in as the owner and open [API performance](http://127.0.0.1:5173/admin?view=health). The visible page requests `/api/v1/admin/operations?health=true` every 30 seconds. Checks are passive. They do not query providers, record locations, or send external notifications. A timeout or outage clears the previous report. A successful refresh restores it.

| Check | What to investigate |
| --- | --- |
| Weather and air models | Check the environment worker if the last attempt failed or a download is over 75 minutes old. Review current UTC hour coverage and ingestion ranges for each of the five saved sites. Missing values are distinct from zero. |
| Current weather | Review the last dashboard lookup for provider fallback, missing rain fields or failure. After 30 minutes request a fresh lookup. |
| Virtual sensors | Check the simulation worker if no frame arrived for 30 seconds. |
| Metro | Open Namma Metro to refresh a missing timetable, expired validity period or daily check. |
| Bus speeds | Request a current traffic route. This on-demand cache expires after 20 minutes. |
| Historical study | Inspect the last manual run in the pipeline dashboard. Its age is independent of hourly feed refresh. |

Route counts, server errors, latest error times and 95th percentile latency use the last 500 requests on this process. Latency ends at response headers. Restarting the API resets the request window and on-demand observations. Field checks do not measure agreement with physical weather stations.

## Voice and initial setup

Press Alt+Shift+V once per command. Try “Change the language to Kannada”, “Change the language to Hindi” or “Change the language to English”. English tab names still work after switching. In Namma Metro or AI trip planner, say “From station Jnanabharathi” and then “To station Challaghatta”. “From station choose station” focuses the selector. The offline vocabulary in `scripts/LocalVoice.cs` must be updated and rebuilt when the network adds stations.

For optional offline voice commands on Windows, run `powershell.exe -NoProfile -File .\scripts\Install-LocalVoice.ps1` from the repository root with the US English speech recognizer installed. Reload the local dashboard, select Windows offline, press Voice assistant and say “Open weather” when listening starts. This mode sends up to seven seconds of audio to the local backend for fixed English commands. Use the text box for free-form requests.

Use Git, Python 3.12 and Node.js 24 LTS with npm. The Python constraints and npm lockfile capture the tested dependencies. Run the following commands from a clean checkout. Native development needs two terminals.

## Windows PowerShell

For the database-backed dashboard, follow the [database setup](DATABASE.md). The [environment worker instructions](ENVIRONMENT.md#refresh-and-replay) cover automatic weather and air quality updates on a native install. Compose starts that worker as part of the stack.

In terminal one, at the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -c backend/constraints.txt -r backend/requirements-dev.in
.\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

In terminal two:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

## Linux or macOS

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -c backend/constraints.txt -r backend/requirements-dev.in
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

In a second terminal run `cd frontend`, `npm ci`, then `npm run dev`. Visit <http://127.0.0.1:5173>. The development and preview servers forward `/api` requests to port 8000. Stop each server with Ctrl+C.

## Compose

For a clean checkout, follow the [deployment guide](DEPLOYMENT.md) including the proxy verification, expected service states, alternative ports and rollback instructions.

From the root run `python scripts/configure_database.py`, then `docker compose up --build -d --wait`. The spatial service persists data on a named volume. Check the web view on port 5173 and the API on port 8000. Stop with `docker compose down`. See the [database guide](DATABASE.md) for the native database connection, migration, backup and restore commands.

Compose reads the root `.env` if present. Copy `.env.example` to `.env` to override published ports or the environment label. Native startup reads `URBANTWIN_ENV` from the shell. Swagger UI loads its assets from a CDN. The catalog, workspace, and raw OpenAPI schema use local assets.

## Verification

Playwright starts separate services on ports 8110 and 5180 and closes them when it exits. Keep the project virtual environment on PATH so Playwright finds the correct Python executable. Without database settings, the native API serves the local catalog. Use the database guide to enable the study network and spatial tests.

```powershell
# From the repository root in PowerShell
$env:Path = (Resolve-Path '.venv/Scripts').Path + ';' + $env:Path
python -m pytest backend -q
python -m pip check
cd frontend
npm.cmd run lint
npm.cmd run format:check
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

On Linux/macOS activate the virtual environment and substitute `npm` and `npx`. Linux CI uses `npx playwright install --with-deps chromium`. Windows users with Microsoft Edge installed can set `$env:PLAYWRIGHT_CHANNEL='msedge'` and skip the browser download. To capture the overview, set `URBANTWIN_SCREENSHOT` to an output PNG path before running the tests.

The API suite covers configuration, timestamps, metadata, filtering, input rejection and OpenAPI. Browser tests use both real services, exercise narrow-screen layout and inject a failed request to test recovery. The CI workflow also exercises the Nginx-to-FastAPI path inside Compose.

## Integrated checks

Run the full database-backed suite after the native migrations, seed, pipeline and forecast steps. Those checks require existing reader and admin roles. The regular backend run starts two temporary API processes in succession and checks saved account data in an isolated database. The browser suite runs its own preview and API on ports 5180 and 8110. It creates temporary demo accounts in the configured study database.

```powershell
$env:Path = (Resolve-Path '.venv/Scripts').Path + ';' + $env:Path
$env:URBANTWIN_SPATIAL_TESTS = '1'
. ./scripts/Use-LocalDatabase.ps1 -Role admin
python -m pytest backend/tests -q
. ./scripts/Use-LocalDatabase.ps1 -Role reader
$env:PLAYWRIGHT_CHANNEL = 'msedge'
Push-Location frontend
npm.cmd run build
npm.cmd run test:e2e
Pop-Location
```

To restart PostgreSQL as well as the API, run the following optional test with PostgreSQL 17 and PostGIS installed together. Adjust the binary and projection paths for your installation. The test initializes a separate password-protected cluster in the pytest temporary directory, runs the API as the reader role, restarts only that cluster and shuts it down after the check. It uses an available loopback port.

```powershell
$env:URBANTWIN_SPATIAL_TESTS = '1'
$env:URBANTWIN_QA_PG_BIN = (Resolve-Path '.local/pgsql/bin').Path
$env:PROJ_DATA = (Resolve-Path '.local/pgsql/share/contrib/postgis-3.7/proj').Path
try {
    .venv/Scripts/python.exe -m pytest backend/tests/test_workspace_restart.py -q
} finally {
    Remove-Item Env:URBANTWIN_QA_PG_BIN
}
```

The offline browser check blocks external browser traffic and the station lookup. It keeps the local API and PostgreSQL running. At a 375 px width, it uses saved model weather, saves a closure and compares the unreachable trip count with the copilot answer. At 1024 px, it reloads report history and checks the downloaded JSON against the same simulation ID and answer. A separate check removes the session cookie before a download and verifies the next demo user starts with empty history.

For a focused website review, use the same spatial test settings and run `npm.cmd run test:e2e -- tests/review.spec.ts tests/integrated.spec.ts` in the frontend directory. The mobile navigation test uses simulated provider outages. The 3D interaction test requires the local Bengaluru tile archive and skips when the source is online. The [review record](../PROJECT_STATUS.md#milestone-19--website-review-and-3d-performance) explains the desktop and mobile measurements.

## Dependency changes

Edit the appropriate `backend/requirements*.in`, resolve in a clean Python 3.12 virtual environment, and regenerate `backend/constraints.txt` with `python -m pip freeze`. Install frontend changes with npm and commit both manifests. Re-run the suites after resolution.
