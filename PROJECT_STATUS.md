# Project status

Updated 6 December 2026. Milestones 1–5 deliver the application foundation, spatial persistence, data pipeline, accounts and signed-in command centre. Milestones 6–15 remain open. The [roadmap](ROADMAP.md) lists each acceptance check.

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

Milestone 6 adds the interactive geospatial twin with selectable roads and zones.

## Milestone 5 evidence

- The signed-in command centre has four bookmarkable sections. Desktop uses a sidebar and narrow screens show labelled navigation above the content. Signing in from a section link opens that section.
- The overview links its latest daily mean to the matching pipeline date and source. Coverage cards count accepted hours and available days within the saved history window.
- Browser checks covered mobile preferences, cross-tab sign-out, protected page history, unavailable data, retry, empty history and expired sessions. The checked local desktop and mobile layouts use the burgundy and cream theme.

## Milestone 4 evidence

- The account page supports registration, sign-in, sign-out and isolated one-day demos. The web login executes scoped account operations. Account tables have no direct grants to the web login.
- Database-backed tests exercised password hashing, expired and revoked sessions, account isolation, saved preferences after an API restart and rate limits across app instances.
- The daily analytics API reads the user’s saved metric and date window. The dashboard and account pages use cream text on burgundy surfaces. Hourly and daily charts support line, scatter, bar, area and coverage pie views.
- 27 backend tests and eight Edge browser tests passed locally, including chart switching, keyboard selection and mobile navigation.

## Dashboard interaction checks

Seven browser tests passed locally in Edge against the database-backed API. They cover automatic rotation, direct dragging, rotation after release, manual turning with reduced motion enabled, navigation at 375 px, and keyboard exploration of the hourly values behind a daily mean. The desktop and phone layouts were also visually inspected.

## Milestone 3 evidence

- Archived the original December 4 Open-Meteo temperature and CAMS PM2.5 responses alongside their request metadata and hashes. The local December 5 fetch brought the total to 96 accepted hourly values and four daily means.
- Replaying the December 4 inputs produced 48 duplicates and zero new Silver rows. Separate integration checks exercised missing values, conflicting revisions, concurrent replays, backfilling a partial day, malformed JSON and provider failure.
- The dashboard links each daily mean to accepted hours, original array positions, validation counts and downloadable original bytes. The web API uses its read-only role. See the [pipeline walkthrough](docs/PIPELINE.md).

## Milestone 2 evidence

- Migrated a fresh PostgreSQL 17.12 database with PostGIS 3.7 to revision `0001_spatial`. The `urban` schema has 24 tables and one zone-network view.
- Seeded two synthetic study cells, four nodes and four directed roads. East contains 2,006.20 m of road and West contains 2,006.19 m. Crossing segments contribute clipped lengths to each cell.
- Passed 17 backend tests and four Edge browser tests. Checks cover storage constraints, read-only grants, index eligibility, spatial join correctness, outage behavior and frontend/backend integration.
- Replayed migration and seeding, restarted the local PostgreSQL process, and restored a custom-format backup into a new database. The schema revision, fixture data and derived summaries matched throughout.
- Compose provides a named data volume and a separate migration service. [Database setup and recovery](docs/DATABASE.md).

Use the [latest foundation workflow](../../actions/workflows/foundation.yml) for remote CI evidence. See [setup](docs/SETUP.md) for local commands and [limitations](docs/KNOWN_LIMITATIONS.md) for feature boundaries.
