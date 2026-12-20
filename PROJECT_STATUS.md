# Project status

UrbanTwin AI is a local Bengaluru workspace with a geospatial twin, traceable data pipeline, virtual sensors, traffic and weather studies, one-hour forecasts, simulations, a city copilot, pipeline monitoring and saved reports. The [roadmap](ROADMAP.md) lists the acceptance checks.

## Pipeline recovery

Applied 0018_recovery locally and started the queue worker. [Owner recovery tools](docs/HUB.md#pipeline-recovery) cover reconciliation, contract drift and operator retries. Seven existing runs reconciled without drift. The live queue was empty. Disposable PostGIS tests exercised rejection, replay, a corrected provider fixture and duplicate protection. The pipeline, spatial and admin suite passed 21 tests. All four hub browser tests, frontend lint and build passed. External refetch used a fixture in tests. Public deployment was not performed.

## Route alerts, offline guide and owner operations

Applied 0017_hub locally. See [features and limits](docs/HUB.md). The isolated admin and weather checks passed (13 tests), along with eight browser tests and the installed offline guide test covering 88 stations and four lines. The frontend build and lint passed. The API reader cannot select the contact table directly. SMS, background push and a live metro incident feed are not connected. Device notification delivery depends on the browser and has not been tested on a physical phone.

## Weather verification · 19 December 2026

WeatherAPI.com now supplies current conditions when configured, with Open-Meteo as fallback. A ten-location comparison at 10:45 IST against Google demo readings at 10:54 IST found smaller mean absolute differences for WeatherAPI in temperature, humidity and wind. All readings were dry. This single snapshot does not establish accuracy in rain or at other times.

Corrected precipitation selection, partial Google responses and refresh timing. Added airport wind comparisons. All five current fields and timestamps matched Open-Meteo across ten presets at 09:30 IST. All 1,974 indexed coordinates passed validation. Google Search and Open-Meteo differed for Kengeri at 09:00 IST. No Google Weather key was configured. See [weather sources](docs/ENVIRONMENT.md).

## Current weather fallback · 20 December 2026

If the signed-in API weather lookup fails, the weather card now requests the same no-key Open-Meteo current endpoint directly from the browser. It rejects provider samples over 30 minutes old or outside the selected locality, then falls back to cached or archived data only if the direct request also fails. Cached or archived results retry after one minute. Frontend production build passed; the fix is pushed as `b465ee6` and Vercel deployment is pending platform confirmation.

## Next work · 18 December 2026

### Welcome page

Signed-out visitors choose Create an Account, Sign in as User or Sign in as Admin before entering credentials. Back clears the form. The demo button is removed. Browser fixtures use the existing temporary-session API directly. Verified all three paths at 375 px on the local site. Build, lint and 10 browser tests passed.

### Caching and performance · Phase 5

Added [public data revalidation](docs/SETUP.md#performance-checks), on-demand environment compression and deferred private dashboard loading. No new service is required. Local Edge recorded 390,720 bytes of initial sign-in JavaScript before and 262,111 after. Opening a signed-in dashboard still loads the private chunk.

| Public data | Previous transfer | First optimized transfer | Unchanged repeat |
| --- | ---: | ---: | ---: |
| Place names | 101,269 B | 24,303 B | 300 B |
| Guide venues | 432,519 B | 97,320 B | 300 B |
| Current metro | 62,098 B | 9,269 B | 300 B |
| Environment | 58,429 B | 10,140 B | 10,139 B |

These are local Edge Resource Timing estimates including header overhead. The repeat column uses the seventh request in a fresh browser session. Timing varied with load. The full backend run passed 91 tests, and the selected Edge suite passed 21. After the final metro parsing optimization, seven focused tests passed and the proxy benchmark was repeated. Production load remains unverified.

### Admin analytics · Phase 4

Applied `0015_engagement` locally. [Visit patterns](docs/SETUP.md#visit-patterns) adds an owner-only hourly heatmap, repeat-visitor breakdown, tab filter and aggregate CSV. The migration reads existing view events without collecting new personal information. The reader role can execute the owner-checked aggregate and cannot select raw activity.

All 91 backend tests and five Edge admin tests passed. Tests covered demo isolation, repeated visits on separate Bengaluru dates, keyboard inspection, CSV totals and mobile width. The frontend build and lint passed.

### Security and recovery · Phase 3

Successful authentication retires the previous browser session. The owner session page shows sign-in errors and rate limits within the API process request window. The backup worker rechecks archive integrity hourly and retries failed verification. See [database recovery](docs/DATABASE.md) for local recovery steps.

An isolated restore of a fresh PostgreSQL snapshot matched 42 persistent tables. The drill verified excluded sessions, excluded rate-limit counters and private table access. All 91 backend tests, five Edge admin tests, lint and the frontend build passed. This is same-drive recovery. Off-device storage and recovery after device loss remain untested.

### Backend monitoring · Phase 2

The owner [API performance view](docs/SETUP.md#owner-monitoring) shows seven checks and recent route errors with response times. The local reader confirmed current weather and air model coverage, advancing virtual sensors, 88 metro stations and the last successful historical study. On-demand traffic and weather checks require user lookups. Alerts are visible in the dashboard only. External station agreement remains unverified.

All 89 backend tests and four Edge admin tests passed, including access checks, failed refresh and recovery. The frontend build and lint passed. The local proxy served the updated bundle and returned 401 with no-store for the signed-out monitoring request.

### Backend audit · Phase 1

The local stack was offline after an interrupted database shutdown. PostgreSQL completed recovery. The documented startup log now sits outside PGDATA to avoid a Windows sharing conflict. Added [native restart instructions](docs/SETUP.md#restart-an-existing-native-windows-installation) and a database readiness endpoint. Repeated startup succeeded. All 86 backend tests passed with local PostGIS access. Signed-out requests to admin operations and user profile returned 401. The proxy served the workspace, zones and 88 metro stations with the feed marked fresh.

Weather and air downloads resumed at 23:19 IST, simulated sensor frames advanced, and the API reported a city-only Supabase commit of 1,255 changed rows. The separate historical pipeline last succeeded on 6 December. Generated traffic and virtual sensors remain simulations. A verified backup marker exists for 18 December. Full restore, external provider accuracy and production load remain untested.

The local MVP is complete at `v1.0.0`. The [Phase 2](ROADMAP.md#phase-2--website-completion) website review is complete. The website remains local. Milestone 20 is the remaining public deployment step, pending the owner's hosting choice and approval.

## Voice input recovery

The Windows grammar covers the 88 stations in the local metro feed. English commands open tabs even when their labels are translated. Edge tests cover saved Kannada and Hindi preferences, the station prompt and selecting Jnanabharathi to Challaghatta in Namma Metro and AI trip planner. Recognition uses phrases without enrolling speakers.

The Windows development site defaults to offline English dashboard commands when the local recognizer is installed. Edge passed an end-to-end test with generated “Open weather” audio through the capture worklet, local API and Windows recognizer. Physical microphone input remains unverified.

The voice toolbar distinguishes browser permission, capture, service, language and connectivity failures. Check microphone requests an audio stream on demand and stops every track immediately. A supported browser with an installed speech pack can offer on-device retry. Dictate or type focuses the command box for Windows voice typing or keyboard use. The Edge regression uses simulated speech events and input streams. Physical microphone capture remains unverified.

## Journey planner, GPS, voice and city layers

- Open AI trip planner. A small local Naive Bayes classifier infers price or time preference from English phrases. Character bigrams match suggested station names. Confirm both stations. Metro fares come from the installed table. Auto and cab examples use editable base and per-kilometre rates and the same modelled driving time. The price ranking excludes walking.
- In [Metro Guide navigation](docs/SETUP.md#metro-guide-navigation), select a place, choose Walking or Vehicle, then Start GPS. The browser sends the starting position and rerouting positions to the local endpoint. On-device matching trims completed segments and moves the blue marker. The route index uses simplified geometry without verified crossings. Stop GPS restores the station preview. Movement tests use simulated GPS. Outdoor testing on a phone remains unverified.
- Voice assistant uses browser speech services which may process audio remotely. Alt + Shift + V starts one command. Try Help, Open planner, Cheapest trip from Kengeri to Lalbagh, Read page, Next or Back. Escape cancels speech. Commands work primarily in English. Recognition depends on browser support.
- City map has automatic Bengaluru hour lighting and manual day, golden hour and night presets. Heatmaps show saved weather and air model values around the five study sites. Colours communicate relative intensity. No citywide sensor coverage is implied.
- Open-Meteo provides point weather without a key. Hourly chance uses the forecast hour containing the current instant. Rain accumulation is separate and carries an interval label. Missing current humidity or rain can use the last completed model hour. Missing values remain unavailable. All ten preset localities returned numeric humidity, chance and rainfall during the local check.

## Station to destination

Metro Guide previews separate walking and vehicle routes for selected venues. Emergency listings open the same guide. Start opens manual step guidance. Rebuild both indexes in [Traffic](docs/TRAFFIC.md) after a tile update. One backend routing test and five browser checks passed. Local samples covered five categories around Majestic. A restaurant sharing a vehicle access vertex had no distinct driving route.

## Travel tools and owner operations

Migration `0013_travel` stores language and explicitly saved metro stations and station pairs per account. Emergency assistance uses station proximity within 8 km and links to government helplines. Facility availability and emergency capacity are unverified. English, Kannada and Hindi cover navigation and the new tools. Legacy panel content remains English.

Owner tools cover session revocation, registered accounts active within five minutes, estimated table sizes and row counts, up to 500 recent API responses per process, backup checks and deployment status. Existing Data engineering provides pipeline monitoring and weather refresh. The local Windows backup worker verifies daily snapshots while running. Restart it after reboot as described in [database operations](docs/DATABASE.md). The post-migration restore matched all 42 persistent tables. Recovery into production remains manual.

Public hosting remains pending. Nginx compression and hashed asset cache configuration require a container check before public launch.

## Shared sign-in · 18 December 2026

The [home page](http://127.0.0.1:5173/) offers user and admin sign-in with the same email and password fields, plus registration and demo access. Successful sign-in opens the selected dashboard. A failed owner check issues no cookie. New registrations have user access. Explicit sign-out returns to the home page. Public city information is available at [City overview](http://127.0.0.1:5173/city).

Three local PostgreSQL account and owner tests and 13 Edge checks passed, covering dashboard selection, registration, deep links, sign-out, mobile layout and public city features. The browser sign-in test uses synthetic profiles. The source changes remain local.

## Owner dashboard · 18 December 2026

The [local owner console](http://127.0.0.1:5173/admin) now links the workspace to a registered account directory, filtered activity history, most-visited tabs, daily trends and action counts. The API and database verify a single owner grant on a fresh login. Migration `0012_activity` and the local owner grant are applied. Credentials and private activity stay outside the city mirror. See [database operations](docs/DATABASE.md#owner-dashboard) for setup, retention and counting rules.

The full PostGIS backend suite passed 85 tests. The focused Edge run passed 17 checks across the admin console, accounts, navigation, metro and guide. Owner UI tests used synthetic records and backend tests used isolated accounts. Local checks confirmed one registered owner, denied direct table access for the reader and an HTTP 401 for signed-out admin data requests. The owner's personal sign-in was left to the owner. No public deployment.

## Metro Guide · 18 December 2026

Metro Guide is a separate workspace tab at `/workspace?view=metro-guide`. It opens around Majestic and offers a full rail map, adjacent stops by line, nearby places and citywide name search. The selected stop can be passed to Namma Metro for planning. Namma Metro keeps its original journey, fare, transfer and playback controls and no longer requests the venue index. The local guide uses four supplied pictures for filters, listings and numbered pins. Git and Docker builds use the bundled symbols by default.

All 12 Metro, guide and workspace review tests passed in Edge, including the 13-tab navigation check, mobile layout, the full station archive, marker spacing and the transition from a place to the planner. TypeScript, ESLint, formatting and production build passed. The existing large map bundle warning remains.

## Station guide · 18 December 2026

The [Namma Metro station guide](docs/DATA_SOURCES.md#station-guide) pairs the local 22 November OpenFreeMap archive with the rail network. The local index contains 5,623 named places including 91 police stations, 826 hospitals, 580 hotels, 3,319 restaurants and 807 sights. All 88 stops had at least one mapped result per category within 8 km. Distances are straight-line estimates. Coverage and services have not been verified on site.

Four backend tests and nine Metro and station guide tests passed, including nearest-stop search, mobile layout, marker spacing, offline map failure, replay and transfers. TypeScript, lint, formatting and the production build passed with the existing large map bundle warning. Generated data remains local. The guide does not depend on Supabase.

## Bengaluru map styling · 14 December 2026

The City map, Traffic intelligence and Namma Metro share a [landscape style](docs/DATA_SOURCES.md#citywide-vector-map) with shaded greenery, blue water, road hierarchy and priority labels. Building shapes, heights and materials and the underlying routing network are unchanged. Verified desktop and mobile overviews, neighbourhood zoom, the City centre and Hebbal 3D views, Metro and traffic in Edge. All 15 targeted browser and journey tests passed, including the overview label selection check. TypeScript, ESLint, formatting and the production build passed. The existing large MapLibre chunk warning remains.

## Private city database sync · 14 December 2026

The [Supabase mirror](docs/DATABASE.md#private-supabase-city-dashboard) runs with the native API. Only the twelve selected city datasets are copied. The original 65,910 rows replayed twice with zero changes. After new weather, air and virtual sensor data arrived, the dashboard showed 67,153 rows and then 67,228 on the next automatic pass. The newest sampled records matched local values. All 84 backend tests passed with PostGIS, including replay and outage checks. The website and its accounts remain on the local backend.

## Namma Metro · 14 December 2026

The step-by-step table opens on station selection and shows the train direction, boarding and exit stations, next line and ride time. The Kengeri to Kalena Agrahara check showed changes at Majestic, Rashtreeya Vidyalaya Road and Jayadeva Hospital. Local Edge checks verified this trip in both directions and a direct ride at 1420 px and 375 px. The five Metro tests, type check, lint and production build passed.

The dedicated **Namma Metro** tab at `/workspace?view=metro` now owns the Metro network, station planner, travel time, fares and [trip simulation](docs/DATA_SOURCES.md#trip-simulation). It shares the Bengaluru basemap and 3D buildings with City map. Neither City map nor Traffic intelligence loads the Metro panel. Choose two stations and use **Start simulation** to follow a journey. Playback covers train movement, station dwell, platform changes and connecting waits. It uses estimates and does not represent train telemetry.

All 7,656 directed journeys finished at the expected station and matched their unrounded duration. Of these, 5,062 required a line change. The focused browser run passed 11 tests covering Metro, city map, traffic, operations and 12-tab navigation. The production build, type check and lint passed. Public hosting remains deferred.

On the final Edge build, selecting Majestic on the map opened the station controls. Playback on the Kengeri to Kalena Agrahara trip moved the marker along the Purple Line. **Follow train** kept the marker centred in the 3D view, **Fit trip** restored the route and stepping forward 13 stations displayed the change at Majestic. Reversing and clearing reset playback. The 375 px mobile layout fit without horizontal overflow.

### Earlier integration checks

The City map and Traffic intelligence planners display a [standard one-way fare](docs/DATA_SOURCES.md#metro-fares) beside the journey time. All 7,656 directed fares for 88 stations matched feed `2026-12-07-311a147` (₹10–₹90). This verifies the import against the published feed, without independent operator confirmation of every fare. Edge checks showed ₹60 for Majestic to Kengeri and ₹90 for Kengeri to Kalena Agrahara in both directions. Desktop and 390 px views fit. All 11 focused backend tests and four Metro tests passed, along with type checking, lint and the production build.

The Metro planner now gives an estimated duration for both map and selector input. All 7,656 ordered trips on feed `2026-12-07-311a147` returned a positive estimate. Direct trips had no transfer penalty. Edge showed Majestic to Kengeri in about 31 minutes and Kengeri to Kalena Agrahara in about 1 hour 28 minutes (63 minutes riding, 11 minutes changing platforms and 14 minutes of estimated connection waits). The 390 px layout fit. Initial waits and delays are excluded. The [method](docs/DATA_SOURCES.md#journey-time) uses the timetable and the direction of travel.

Duration checks passed for 10 focused backend tests and all three Metro planner tests, plus TypeScript, lint and production build. The simulated refresh check initially exceeded five seconds and passed after allowing 15 seconds for the second poll. The full unrelated suites were not rerun for this addition.

The initial Metro layer was tested on the city and traffic maps before moving to its dedicated tab. The [public GTFS import](docs/DATA_SOURCES.md#namma-metro) refreshes on demand after 24 hours and keeps the previous validated network on failure. It covers scheduled routes only. Hosting remains deferred.

The local import checked at 12:18 IST returned `2026-12-07-311a147`, with 88 distinct stations on Purple, Green, Yellow and Pink. All 7,656 ordered pairs of different stations yielded connected legs and correctly oriented track endpoints. Local Edge verification included selecting Majestic on the map, toggling Metro in Traffic intelligence, isolating the six-station Pink section and planning Kengeri to Kalena Agrahara in both directions. The planner showed 26 stops and three changes via Majestic, Rashtreeya Vidyalaya Road and Jayadeva Hospital. It fit a 390 px viewport.

All 79 backend tests passed. Type checking, lint and the production build passed with the existing large map bundle warning. Of 32 browser cases, 30 passed initially. The 3D weather-pin check passed after adjusting Metro hit testing and rerunning the map, Metro and traffic checks. The unrelated copilot follow-up still exceeded the five-second assertion in isolation. A separate local browser check received the correct 08:00 IST answer after 10.1 seconds. Docker was unavailable for a Compose volume check.

## Milestone 19 · Website review and 3D performance

On 14 December 2026, local Edge checks opened all 11 tabs at 1440 × 960 and 375 × 812. Both passes covered Overview, City map, Traffic intelligence, Environment, Sensor network, Simulation lab, City copilot, Predictive analytics, Data engineering, Reports and Preferences. The active tab and main controls fit, the page width matched the viewport and there were no visible error alerts. The mobile rail now scrolls sideways, keeping the current tab in view and leaving room for the map. The new browser regression repeats the mobile walkthrough with weather and street providers unavailable.

From the full-city view, **3D** opens a neighbourhood with buildings. A selected map point takes precedence over the default city centre. Changing destination clears the previous weather marker. **Fit entire city** restores the Bengaluru overview. A local archive regression covers these controls and the building worker.

### Map measurements

Local production preview, headless Edge, reduced motion, three visits per size, first visit and two reloads in each browser context. Opening time runs from page navigation until the map’s initial loading notice is gone. The Whitefield interval starts just before selecting the neighbourhood and ends when the loading notice clears after map idle. Perspective response measures the 2D click through two animation frames after the 3D view settled. These are local browser timings, including test polling overhead.

| Viewport | Median city open before | Median city open after | Median Whitefield 3D after | Median 2D response after |
| --- | --- | --- | --- | --- |
| 1440 × 960 | 915 ms | 901 ms | 1,402 ms | 10 ms |
| 375 × 812 | 1,278 ms | 894 ms | 1,402 ms | 8 ms |

The heavier desktop check zoomed out three steps from Whitefield, 400 ms apart, loading 28 additional street tiles per run. Before the change, the longest observed main-thread tasks during those three runs lasted 81, 79 and 87 ms. Afterward, no task over 50 ms was recorded in those zoom sequences. The first desktop move into Whitefield still recorded a 109 ms task. Initial loading varied across runs. These measurements do not predict performance on a physical phone or a public host.

The city map module shrank from 31.42 to 9.69 kB before compression. The 23.26 kB worker loads on demand for street tiles. Three source tiles at zoom 14 contained 19,213 footprints after separation. All matched the original polygon rings, IDs and properties with an added facade seed. Other layers were byte-identical. MapLibre remains a separate 1,054.12 kB chunk (285.02 kB gzip) and triggers Vite’s size warning. The navigation regression checks that non-map views do not load it.

### Local release checks

All 77 backend tests and 30 Edge tests passed. TypeScript, ESLint, Prettier, the production build and Python dependency checks passed. Registered-account tests recovered the same private study after restart and sign-in. The offline browser walkthrough and local release verifier confirmed the 1,810 unreachable simulated trips, matching copilot evidence, JSON and CSV content, PDF availability, account isolation and sign-out. Docker was unavailable for a local Compose rerun. The clean Compose check remains part of CI.

## Milestone 18 · Conversational city copilot

The [offline copilot](docs/COPILOT.md) now accepts follow-ups on a selected exchange. Simulation replies keep the saved run and IST hour unless another is requested. Traffic comparisons keep the study date. Weather and air replies keep the download and model hour when switching sites and metrics. The backend resolves the parent from the account’s last 50 turns and rechecks simulation ownership. Read-only evidence links now select the relevant study snapshot, virtual sensor tick, forecast version or pipeline audit.

On 14 December 2026 a local Edge session followed Kengeri temperature to Whitefield temperature and then Whitefield humidity. All three replies used download 91 at 06:30 IST. The humidity answer matched the original provider array. All six available public study links opened. The signed-in release walkthrough separately verified a private closure simulation with 1,810 unreachable synthetic trips, consistent JSON, CSV and PDF exports, account separation and sign-out.

Regression checks covered selecting an earlier closure after saving a surge, reopening a conversation, changing hours, baseline comparison, missing model values and rejected foreign turn IDs. A refresh-queue test also exposed inconsistent clocks. The environment worker now uses database time and clears only the request observed before fetching. A request arriving during a download remains queued.

All 77 backend and 28 Edge tests passed locally. TypeScript, ESLint, formatting and the production build passed. Vite’s large-bundle warning remains for milestone 19. The copilot supports a fixed set of questions over the saved studies. Live conditions and arbitrary neighbourhood weather remain in the dedicated views.

## Milestone 17 · Weather and flood information

The [weather view](docs/ENVIRONMENT.md#current-conditions) refreshes ageing samples earlier and distinguishes saved precipitation intervals from current estimates. A separate panel checks the selected point against local vulnerability buffers even when the provider is unavailable. [Route weather](docs/TRAFFIC.md#mapped-vulnerability-and-weather) shows download times and links to current lookups for the start, midpoint and destination.

On 14 December 2026, Edge displayed the same five metrics, units and sample time as direct Open-Meteo responses for the 06:30 IST model update. Wind direction and interval matched at the API boundary. These values document one comparison. They cannot establish street-level conditions or agreement with other providers.

| Locality | Temperature | Humidity | Wind | Precipitation chance | Amount over 15 minutes |
| --- | --- | --- | --- | --- | --- |
| City centre | 18.8 °C | 99% | 6.1 km/h | 0% | 0 mm |
| Kengeri | 18.3 °C | 98% | 6.2 km/h | 0% | 0 mm |
| Whitefield | 19 °C | 99% | 5.9 km/h | 0% | 0 mm |
| Yelahanka | 18.6 °C | 100% | 6.4 km/h | 0% | 0 mm |
| Electronic City | 18.8 °C | 99% | 5.7 km/h | 0% | 0 mm |

The installed ArcGIS download matched its saved SHA-256 digest and reproduced all 191 normalized points. The phone layout showed both overlapping zones at the Nanada gokula site, including its 150 m buffer. The Kengeri reference point had no match. Live flood status remains unknown. All nine links across three Kengeri–Jayanagar options matched the returned coordinates. Opening Alternative 2’s midpoint showed the correct current lookup.

All 75 backend and 27 Edge tests passed locally. Cases include private responses, missing and malformed layers, weather outages, stale samples, hour selection across midnight IST and missing rainfall versus zero. TypeScript, ESLint and the production build passed. The existing large-bundle warning remains for milestone 19.

## Milestone 16 · Traffic and alternatives

[Route cards](docs/TRAFFIC.md) now show distance-based colour strips and unreported kilometres. The comparison shortcut accounts for every grey metre on the alternative. The planner shows source and check times in IST and schedules an earlier refresh as readings approach expiry. Clicking a pale purple alternative switches routes without moving A or B.

On 14 December 2026, a local Edge walkthrough compared the route responses and rendered card and detail strips against the public Reclaim City snapshot from 06:31:08 IST. The check reversed the endpoints for each pair. All 870 matched stretches across 22 options agreed on stop pair, bus count, speeds and slowdown band. Ten stretches were red, including repeated sections shared between options. These figures describe that snapshot only.

| Trip | Outbound coverage in route order | Return coverage in route order |
| --- | --- | --- |
| Kengeri to Jayanagar | 45%, 74%, 85% | 29%, 60%, 75% |
| Malleshwaram to Hebbal | 50%, 57%, 29% | 43%, 45%, 43% |
| Indiranagar to Whitefield | 94%, 98% | 60%, 84% |
| Yelahanka to Electronic City | 48%, 71%, 73% | 80%, 78%, 83% |

The live check verified feed agreement. Exact road matching at flyovers remains uncertain. No authorised car feed was configured. Car times and delays remain simulations. The Kengeri map click selected Alternative 2 with one total route request, unchanged endpoints and no horizontal overflow at 375 px. The mobile regression covers misleading coverage percentages, early expiry, partial readings above 99%, recommendation bounds and offline grey sections.

All 74 backend and 26 Edge tests passed locally. TypeScript, ESLint and the production build passed. Vite still flags large bundles including MapLibre for the milestone 19 performance review.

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

## Milestone 15 · Release 1.0.0

The [release tag](https://github.com/Suri1107/UrbanTwin-AI/tree/v1.0.0) identifies the accepted revision. Compare its peeled commit with the matching successful [workflow run](https://github.com/Suri1107/UrbanTwin-AI/actions/workflows/foundation.yml). Both the application checks and the independent clean Compose job must pass before tagging. Public hosting remains outside this local release.

- On 13 December 2026, 74 backend tests passed with PostgreSQL/PostGIS and 26 Edge tests passed against the built frontend. TypeScript, ESLint, Prettier and the production build passed. MapLibre still triggers the large-chunk warning.
- The [release verifier](scripts/verify_release.py) passed through the local web proxy. It confirmed the API and frontend versions match, 1,810 synthetic trips became unreachable at 18:00 IST, the saved copilot citation and JSON/CSV content agreed, a PDF was served, and access failed from another account and after sign-out.
- The [deployment guide](docs/DEPLOYMENT.md) describes the six services and empty-volume check. Docker was unavailable on the Windows laptop. The clean Compose job runs on a separate Linux runner and checks Nginx, sensor resume, restart and restoration.
- Captured [street routing](docs/images/route.png), [closure results](docs/images/closure.png), [copilot evidence](docs/images/copilot.png) and [reports](docs/images/reports.png) from a temporary demo account. The [interview guide](docs/INTERVIEW_GUIDE.md) includes measured résumé claims and the forecast comparison.

## Single site cursor · 13 December 2026

- Replaced the eleven tab-specific SVG pointers with one transparent mint, blue and violet cursor based on the supplied screenshot. The site uses a 32 CSS pixel square with a click point at (4, 3). The 64 px resource provides the same artwork at double density. Text editing, resizing, active map dragging and forced colours retain native affordances.
- Verified the home page and all eleven workspace tabs at 1× and 2× in Edge. Both densities placed the map pin at the same coordinates and loaded the expected PNG. Five focused Edge tests, TypeScript, ESLint, Prettier and the production build passed.

## Public Bengaluru speed layer · 13 December 2026

- **Now · IST** on the local route planner uses [recent BMTC observations via Reclaim City](docs/TRAFFIC.md#current-bengaluru-observations). The public feed requires no credential and receives no trip endpoints. A single snapshot supplies all route options. Simulated car times remain separate. The existing optional TomTom route mode still needs the owner's account key. OpenWeb Ninja was evaluated but is not enabled.
- The citywide test response contained 3,087 stop-to-stop features, with 3,085 providing current data and a free-flow reference. Verified matches in both directions for Kengeri–Jayanagar, Yelahanka–Electronic City, Indiranagar–Whitefield and Malleshwaram–Hebbal. Coverage varies with direction, service and time. It does not measure private-car speeds.
- In the 20:58 IST source snapshot, 6,301 m of the 13.42 km shortest Kengeri–Jayanagar path matched the feed, including 1.45 km of heavy bus slowdown. The Edge check compared all 34 rendered section colours against their data, clicked a red stretch, verified its 13.6 km/h median against 22.7 km/h free flow, refreshed an alternative and checked the full route at 375 px.

- Passed 74 backend tests with PostGIS, 26 Edge tests including automatic refresh during a feed outage, TypeScript, ESLint, Prettier and the production build.

## Route traffic and workspace cursors · 13 December 2026

- The [planner](docs/TRAFFIC.md#locate-a-delay) models running time by street class and junction waits. Route choices show heavy distance separately from the overall rating. The map, distance strip and list use the same sections and support zooming to a delay. Provider gaps are marked unreported. No live TomTom key was available, so provider overlaps were verified with fixtures.
- Checked four pairs on the installed graph at 02:00, 13:00, 18:00 and 20:00 IST. These covered Kengeri to Jayanagar, Yelahanka to Electronic City, Indiranagar to Whitefield and Malleshwaram to Hebbal. The 13.42 km Kengeri route showed 5.04 km of synthetic heavy traffic at 20:00 and none at 02:00. In Edge, clicking the red line near Ideal Homes Layout opened the 3.77–4.01 km section. These checks validate model behaviour and rendering. Actual queues remain unverified.
- Verified the desktop and 375 px layouts and the cursor assigned to all 11 workspace views in Edge. Original SVG artwork uses a glass water pointer for Environment and a blue car for Traffic intelligence. Text input, active map dragging, touch and forced-colour modes retain native behaviour.
- Passed 69 backend tests and 25 Edge tests, plus two repeat browser checks after refining small-screen lines. TypeScript, ESLint, Prettier and the production build passed.

## Current weather verification · 13 December 2026

- The [Environment dashboard](docs/ENVIRONMENT.md) opens on current conditions. It identifies the provider, selected coordinates, sample time and check time. The hourly archive is a separate study with its own coordinates and forecast timestamps. Nine shared neighbourhood shortcuts now use the local map index pins.
- At 20:30 IST the five displayed fields matched direct Open-Meteo responses at identical coordinates and sample times for Kengeri, Whitefield, Yelahanka, Electronic City and City centre (25 of 25 comparisons). This verifies the display against its source. Physical conditions at individual addresses and agreement with Google Search remain unverified.
- Passed 66 backend tests with PostgreSQL/PostGIS and 25 Edge tests, plus a repeat of three weather and map tests after adjusting mobile controls. The 375 px test includes nonzero probability with zero accumulation, unavailable probability, cached data and a failed switch to an uncached point. ESLint, TypeScript and the production build passed. Compose YAML parsed, but Docker was unavailable. The optional Google provider and fallback used test responses because no key was configured.

## Milestone 14 · Integrated QA

On 13 December 2026, 56 backend tests and 24 Edge tests passed locally. TypeScript, the production build, ESLint and Prettier passed. The [setup guide](docs/SETUP.md#integrated-checks) describes both restart modes.

- A registered account saved preferences, a closure, a copilot answer and a private report. Two separate API processes read the same records. A second user could not download the report, and a revoked session lost access. A fresh sign-in recovered the snapshot.
- A separate run restarted a temporary PostgreSQL cluster with PostGIS between the two API processes. The API used the restricted reader role. The test stopped that cluster after verification. The normal project database remained online.
- With outside browser requests and the airport endpoint blocked, the mobile workspace fell back to the saved weather study. The 4 December closure produced 1,810 unreachable trips at 18:00 IST. The copilot and downloaded report referenced the same run and count. The browser moved from 375 px to 1024 px and verified sign-out and session expiry.
- The route endpoint now requires a workspace session and request header. Hidden corridor history waits until the study is opened. The route graph reuses bounded in-memory path calculations and invalidates them after a road index change. Weather, flood exposure and live provider requests stay outside this cache.
- In one local Yelahanka to Electronic City study at 18:00 IST, the API measured 13.095 seconds on a cold request and 0.354 and 0.348 seconds on identical repeats. The three route distances, simulated durations and vulnerability counts matched. Other routes and machines can have different timings.

The offline checks require local services. The optional TomTom provider and current flood conditions remain unverified. The build warns about the large, lazy-loaded MapLibre chunk. See the Milestone 15 record for Compose and CI verification.

## Bengaluru route coverage · 13 December 2026

The [route planner](docs/TRAFFIC.md) accepts locality search, two map pins or coordinates. Previous example placeholders have been removed. Rebuilding the road index for edition `20261122_124456_pt` with ground-level junction matching produced 540,070 connected vertices and 1,120,924 directed edges. Of 1,974 indexed place labels, 1,949 snapped within 150 m, 1,969 within 800 m and the remaining five within 1,363 m after opting into the wider search. These checks measure access to the graph. They do not validate every street or turn.

Six browser trips covered a north–south journey, changing one endpoint, coordinate input, two arbitrary map clicks, reversing the pins and the wide search from Varadanaykanahalli to Bairanahalli. In the Yelahanka to Electronic City test, the shortest 35.77 km path intersected 12 mapped vulnerability buffers. Another 43.03 km option intersected seven. The flood layer contains 191 unique sites after validation. Vulnerability and saved model rainfall do not establish current flooding. Live traffic remained unconfigured.

All 55 backend tests and 22 Edge tests passed. Geometry tests cover mid-segment intersections, route order, missing layers, model timestamps and changes of path between identical endpoints. The production build, ESLint and Prettier checks passed.

## Milestone 13 · Monitoring, reports and route planning

On 13 December 2026, all 52 backend tests and 22 Edge browser tests passed locally. ESLint, Prettier, TypeScript and the Vite build passed. Tests covered report isolation, same-snapshot downloads, refresh coalescing, directional shortest paths, provider fallback, mobile route comparison, wind direction and reduced motion. The downloaded one-page PDF was rendered and checked. Compose and a live TomTom response remain unverified.

The [pipeline monitor](docs/PIPELINE.md#monitoring-and-exports) reads the stored ledger. Registered accounts can request worker refreshes. Reports preserve the evidence used for CSV, JSON and PDF.

The installed map edition `20261122_124456_pt` produced 277,023 connected vertices and 553,510 directed edges. The [route planner](docs/TRAFFIC.md) displayed three paths between Kengeri and Whitefield. In the **simulated** 18:00 IST study, the 39.18 km shortest path took 138 minutes and the 39.76 km alternative took 136 minutes. No live provider key was configured. Local routes inherit the connectivity limits of display tiles.

## Milestone 12 · City copilot

The signed-in workspace answers seven suggested questions using fixed PostgreSQL reads. Each supported answer links to evidence and shows the study timestamp in IST when available. The rule-based assistant works offline. Each account can reopen its latest 50 exchanges, including answers for which the database lacked evidence.

On 12 December, three backend checks passed against PostgreSQL and four Edge checks passed for the simulation lab, locality weather and City Copilot. These covered account isolation, missing simulation evidence, saved answers after refresh, simulation playback and coordinate selection. Browser weather checks used controlled provider responses.

## Milestone 11 · Simulation lab

- Implemented account-owned scenarios for directed-corridor closure, demand surge, heavy rainfall and capacity improvement. Each run stores its parameters, seed, source/network version, engine version, hourly baseline and hourly outcome. Saved runs can be reopened and downloaded as JSON.
- The dashboard supports hourly playback and scrubbing, map selection, route metrics, hourly chart comparison and unreachable trip accounting. Results use the same 24-hour day selected from the traffic source.
- The deterministic engine makes four incremental shortest-time assignments per hour. On the locally saved 4 December 2026 18:00 IST fixture, closing the Whitefield corridor left 1,810 trips/h unreachable out of 16,778 demand trips/h. This is a worked synthetic-study result, not a live traffic measurement.
- Account-scoped PostgreSQL functions own simulation writes, history and results. Migration `0009_simulation` is applied in the local database.
- See the [simulation method](docs/SIMULATION_METHODOLOGY.md) for formulas, units and limits. The network has only 12 directed corridors and no observed citywide OD matrix.

## Bengaluru locality weather coverage

- Added a searchable named-place index for the currently imported Bengaluru city-map archive. The local generated index contains 1,974 place points from its OpenFreeMap zoom-14 place layer. Index generation command and map-source attribution are documented in [Data sources](docs/DATA_SOURCES.md#citywide-vector-map).
- Users can search those map names, enter latitude/longitude within the metro map bounds, or click any point on the map. Selected map coordinates receive a visible marker. The panel requests Open-Meteo current model fields and identifies its resolved grid coordinates and timestamp in IST.
- This is coordinate-based gridded model weather. It does not constitute a complete official ward register or station observations. Exact official locality boundaries and weather-station coverage are not available in this source.

## Milestone 10 evidence

- Evaluated four demand estimates on 2,016 held-out hours across 12 corridors. The fitted model had MAE of 24.455 vehicles/hour. The trailing profile scored 24.449 and the weekly baseline scored 30.338.
- The dashboard exposes the validation and test results, historical forecasts and anomaly hours, corridor peak errors and a next-hour inference using the stored model. The [model card](docs/MODEL_CARD.md) gives the split dates, training command, limitations and a worked example.
- All 45 backend tests and 17 browser tests passed locally. Changing the final held-out target in an isolated database left the fitted tree, validation scores and anomaly cutoff unchanged.

## Milestone 9 evidence

- Seeded seven synthetic sensors, 123 actual stored samples and three resolved alert intervals over the first 24 simulated minutes. Replaying the seed preserved counts. Two concurrent clock requests committed one new tick.
- Verified fresh SSE ticks 29 and 30 through the local web proxy, including reconnect using the last received event ID. A browser test also replayed the saved vehicle-speed fault from tick 12.
- All 42 backend tests and 16 browser tests passed locally, including sensor selection and event replay at 375 px. The [sensor walkthrough](docs/SENSORS.md) documents sampling periods, units, fault injection and recovery.

## Milestone 8 evidence

- On 7 December 2026 the restricted refresh worker retrieved 120 hourly values per field at five Bengaluru locations from both weather and air quality feeds. The Environment panel links each feed to its exact original JSON.
- The locally served dashboard replayed an older edition. The browser tests exercised the city map’s cached weather after a failed live request, mobile chart selection and missing neighbourhood data.
- In the Whitefield scenario, adding 60 mm of rainfall raised the estimated excess from 0 to 32.4 mm at 65% sealed surface and 8 mm/h drainage. The [walkthrough](docs/ENVIRONMENT.md) gives the calculation and its limitations.
- All 40 backend tests and 15 browser tests passed locally, including database replay, cache expiry handling, source checksums and a 375 px scenario view.

## Milestone 7 evidence

- Generated 8,064 hourly traffic records on 12 directional corridors for 9 November through 6 December 2026. Scenario replay preserved existing records and recreated a missing corridor’s history.
- The dashboard compares peak and off-peak hours, ranks bottlenecks, charts hourly or daily history and shows sector averages. Browser verification followed a dashed corridor from the city map into its matching history. The mobile test exercised the same dashboard at 375 px.
- All 34 backend tests and 14 browser tests passed locally. The [traffic walkthrough](docs/TRAFFIC.md) includes a reproducible example with inputs, units and assumptions.

## Milestone 6 evidence

- Expanded the default map to Bengaluru and its outskirts. Imported 949 vector tiles from the 22 November 2026 OpenFreeMap edition. Confirmed city-scale roads, a selectable extruded building in Whitefield, navigation to Kengeri and a 375 px mobile layout. The weather API returned a timestamped Bengaluru temperature without credentials.

- The 7 December extract contains 1,169 OSM highway ways and 710 building footprints within two study cells. Its SHA-256 is `e5980c5ab75fdfd92aa0da80143b823f9f9db23137f23b3f383f3a0ef3c5a90c`. The operator can replay the original, and the twin runs offline after import.
- Browser inspection verified the State Central Library’s 10 m tagged height, selected building outline and 3D walls. The map supports pan, rotation, tilt, zoom, keyboard navigation, a flat view and layer controls. Both temperature and PM2.5 link back to the daily pipeline evidence.
- PostGIS integration tests cover the fresh-install study fixture, clipped lengths and areas, source versions, heights, replay and failed imports. Browser tests exercise mobile study filtering and selecting a building by clicking its roof.
- All 32 backend tests and 12 browser tests passed locally. The 375 px viewport check confirmed that the page fits the screen.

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

Use the [verification workflow](https://github.com/Suri1107/UrbanTwin-AI/actions/workflows/foundation.yml) for remote CI evidence. See [setup](docs/SETUP.md) for local commands and [limitations](docs/KNOWN_LIMITATIONS.md) for feature boundaries.
