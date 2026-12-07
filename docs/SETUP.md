# Development setup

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

## Dependency changes

Edit the appropriate `backend/requirements*.in`, resolve in a clean Python 3.12 virtual environment, and regenerate `backend/constraints.txt` with `python -m pip freeze`. Install frontend changes with npm and commit both manifests. Re-run the suites after resolution.
