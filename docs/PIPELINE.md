# Trace a daily mean from the dashboard to its source

Open **Pipeline evidence**, choose **2026-12-04**, and click **Mean temperature**. The 24 hourly temperatures in the archived response sum to 548.2 °C when added numerically. Dividing that sum by 24 gives approximately 22.8417 °C, displayed as **22.84 °C**. Each Silver row points to its zero-based position in the original JSON arrays. Open **Original JSON** to validate the numbers independently. The panel also shows the fetch time, request URL, checksum and validation results.

## Reproduce

A fresh `docker compose up --build -d --wait` after the [database setup](DATABASE.md) applies the migration and loads one real archived day for both feeds. Startup and CI use the bundled responses offline. Compose retains the database in its named volume.

| Operation | Command from the repository root |
| --- | --- |
| Reprocess both bundled downloads | `docker compose run --rm migrate python -m app.pipeline demo` |
| Fetch both providers for a specific supported day | `docker compose run --rm migrate python -m app.pipeline fetch --day 2026-12-05` |
| Fill missing or partial days in the previous seven complete UTC days | `docker compose run --rm migrate python -m app.pipeline sync` |
| Replay a particular Bronze download without network access | `docker compose run --rm migrate python -m app.pipeline replay 1` |

Use a download ID shown by the dashboard. The live provider's available date range can change. The December 4 sample is included to keep a reproducible baseline. On native Windows, load the owner connection, then use the same Python module from the backend directory:

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
.\.venv\Scripts\python -m alembic -c backend/alembic.ini upgrade head
cd backend
..\.venv\Scripts\python -m app.seed
..\.venv\Scripts\python -m app.pipeline demo
```

The API continues using the reader connection. Live ingestion runs explicitly via the CLI. An operator can invoke `sync` from a scheduler. It skips a source/day when all 24 distinct hours exist and retries incomplete days on subsequent invocations. Use `fetch --day` for a deliberate backfill outside that window. A failed source gives the command a nonzero exit code and the other source still runs.

## Storage and checks

| Layer | Storage | What to verify |
| --- | --- | --- |
| Bronze | `bronze.downloads` | Exact response bytes, requested date and URL, UTC fetch timestamp and SHA-256. Separate acquisitions preserve their own metadata. Replaying an existing download reuses its ID. |
| Silver | Typed weather and air tables exposed by `silver.hourly_values` | UTC hour, metric, standardized unit, study cell, provider, run and original row position. Unique source/cell/hour keys prevent double-counting. |
| Gold | `gold.daily_means` | Arithmetic mean of accepted hours per UTC day, metric, source and cell. The view exposes sum and count. Coverage is displayed as hours out of 24. |
| Audit | `urban.pipeline_runs`, `urban.quality_results`, `bronze.quarantine` | Duration, mode, status, read/written/duplicate/rejected counts, per-rule failures and rejected raw positions. Each completed processing pass balances input = written + duplicate + rejected. |

Both feeds are requested at 12.975° N, 77.585° E. A PostGIS point-in-polygon join assigns the **requested point** to the synthetic West study cell. The original response retains the provider's actual grid coordinates. These grids have different resolutions. The demo describes model estimates at this point. It cannot establish differences between Bengaluru neighborhoods.

The parser checks the registered source URL, returned coordinates within one degree of the request, UTC metadata, aligned hourly arrays and recognized units. It accepts finite numeric values on hourly boundaries within the requested UTC day. Temperature is normalized to °C and PM2.5 to µg/m³. The broad plausibility bounds are −90 to 65 °C and 0 to 10,000 µg/m³. Missing or invalid values are quarantined. Means use the accepted hours with no imputation.

The first accepted value for a source, cell and hour is retained. Identical values are counted as duplicates. A later conflicting value is preserved in Bronze and flagged for review. New valid hours can fill a previous gap. Per-source PostgreSQL advisory locks serialize writers, including concurrent replays.

The CLI commits a run record, then a Bronze snapshot, before validating the payload. A structural failure leaves the original available for diagnosis. The Silver writes, quarantine, per-rule checks and successful watermark commit together. A worker taking over an abandoned source lock marks interrupted runs failed. The watermark represents the latest accepted event time; an incomplete earlier date still qualifies for backfill.

## Read-only API

Under `/api/v1/pipelines`, `summaries` and `runs` support bounded limit/offset pagination. Use `lineage?source_id=open-meteo-weather&zone_id=demo-west&day=2026-12-04` for contributing records, `runs/{id}` for validation and quarantine, and `downloads/{id}` for the original bytes. The download's ETag is its SHA-256 digest. The dashboard shows the latest 28 summary groups and 10 runs.

## Monitoring and exports

After applying migration `0011_reports`, open **Data engineering** in the workspace. Every 30 seconds while the tab is visible, the monitor reads the pipeline ledger and counts stored Bronze downloads, Silver hourly rows and Gold summaries. Acceptance is total written divided by total read minus duplicates, expressed as a percentage. A zero denominator displays “Awaiting input”. Environmental feeds show separate fetch and attempt times. Registered accounts can queue a refresh of eligible feeds. Requests coalesce while pending or within five minutes of an attempt. The environment worker must be running for queued requests to complete.

Choose **Reports → Generate report**. A single repeatable-read transaction saves an account-owned snapshot in `urban.reports.provenance`. It includes pipeline totals, the latest stored synthetic traffic, saved model weather and air quality, virtual sensors, simulation history, forecast evaluation, quality checks and a city centre rainfall scenario. Missing evidence is identified in the section. A report does not capture a live route search.

The list shows the latest 100 reports for the current account. PDF, CSV and JSON use the same source timestamps and saved values. Generate a new report to include newer readings. Demo reports expire with the demo account.

## Data credits

The two small December 4 JSON responses are distributed unchanged with fetch manifests. UrbanTwin generated the normalized rows, summaries and quality statistics. Weather data is from Open-Meteo. PM2.5 data is from the Copernicus Atmosphere Monitoring Service via Open-Meteo. [Weather API](https://open-meteo.com/en/docs) · [air-quality API and acknowledgements](https://open-meteo.com/en/docs/air-quality-api#citation) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [provider terms](https://open-meteo.com/en/terms)
