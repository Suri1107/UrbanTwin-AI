# Data sources

## Namma Metro

The Namma Metro tab uses [Reclaim City's public Bengaluru GTFS](https://github.com/reclaimchennai/India_GTFS/tree/main/karnataka/bengaluru). Stations and tracks are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. This community feed can lag operator changes. See the [BMRCL map](https://english.bmrc.co.in/schematic-route-map/) for comparison. The six-station [Pink Line opening](https://www.jica.go.jp/english/overseas/india/information/press/2026/1587234_70871.html) corresponds to Kalena Agrahara–SG Palya (Tavarekere) in the December 2026 feed.

`GET /api/v1/city/metro` starts a background refresh on first use, after 24 hours or outside the feed service dates. The panel rechecks hourly while open. A failed download or validation preserves the last good network with a warning and a 15-minute retry delay. The first download needs internet. Run `python -m app.metro` from `backend` with the project environment to refresh manually. The backend keeps SHA-256-named originals and an atomically replaced `network.json` under `data/city-map/metro` or `URBANTWIN_METRO_DIR` (Compose volume `metrodata`).

The importer selects the longest scheduled trip per BMRCL line within calendar date ranges, joins platforms by parent station and checks track order, coverage, interchanges and city bounds. The planner traverses adjacent stations in both directions, with one step per stop. It clips the supplied track at the boarding and exit stations. Rail colours identify lines independently of road speed.

### Station guide

Open **Metro Guide** at `/workspace?view=metro-guide` to explore the area around a stop. The guide starts at Majestic when available. Select a station, use the adjacent stops on the route strip or choose **Full network** to pick a stop from the map. At an interchange, choose a line to change the neighbours on the strip. The station list, search and walking links remain usable if the basemap does not load.

**Plan trip in Namma Metro** passes the station ID as `to` to the separate planner. The planner checks that ID against the current network. Only Namma Metro loads playback controls and displays fares, travel times and transfers. The planner does not fetch the places index.

Local builds can use optional artwork in `frontend/src/guide-art/` named `hospital.png`, `police.png`, `hotel.png` and `restaurant.png`. That folder stays outside Git. Builds without those images use bundled symbols. The badges identify categories and do not indicate official approval or verified service status.

Run `node frontend/scripts/index-localities.mjs` after importing a city map. It builds both locality labels and `data/city-map/<revision>.venues.json` from the local OpenFreeMap archive. The guide uses zoom 14 OpenMapTiles points of interest from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. The date in the guide identifies the map edition. Rebuilding the Metro schedule alone does not refresh places.

The index keeps named hospitals, police stations, hotels, restaurants and sights including parks, museums, attractions, monuments and malls. Hospital and police entries must also match a name filter to reduce unrelated listings. The guide excludes recognisable animal hospitals, traffic and cyber police units. The filters can miss local names. Matching names in the same category within about 60 m are merged to reduce duplicate markers. Community labels may be incomplete, outdated or incorrectly classified. No opening hours, medical capability or emergency availability is verified.

`GET /api/v1/city/tiles/venues` serves only the active edition. Missing files return 404 and leave train planning available. The browser ranks places by great-circle distance from the GTFS station point. **All** returns one per category within 8 km. Selecting a category returns up to five within that radius. Citywide name search can also find places beyond 8 km and compares every station to the mapped point. The closest station by distance may differ from the best entrance or walking route. Choosing the walking link sends the two map coordinates to Google Maps. Looking up places in the guide requires no device location or external search service.

For a local coverage check, enable `URBANTWIN_GUIDE_TESTS=1` and `URBANTWIN_SPATIAL_TESTS=1` with the seeded workspace and run the frontend Playwright suite for `tests/stationGuide.spec.ts`. The archive test checks all stations and uses Kengeri and Lalbagh as examples.

### Journey time

For each direction, the importer groups full-length trips with matching station order. It computes median arrival and departure offsets from the first departure in GTFS `stop_times.txt`, including times past midnight. Each ride lasts from departure at the boarding station to arrival at the exit station, including intermediate stops. At each change it adds the directional minimum platform transfer from `transfers.txt` and half the connecting line's median train interval. Intervals come from `frequencies.txt` or consecutive departures within the same service and direction. Half an interval approximates an unsynchronised connection.

The result is a typical estimate for the fewest-stop route, rounded once to minutes. It excludes the initial wait, station access, delays, and individual departure or service-day constraints. Missing directional timings, transfer rules or connection intervals result in an unavailable estimate. Recent topology-only caches rebuild from the saved ZIP without changing the download timestamp.

### Trip simulation

Playback uses the unrounded journey duration. For each pair of consecutive stations the marker follows the supplied track vertices, weighted by approximate distance. Acceleration and braking each take 15% of the simulated segment time. These are visual assumptions. The marker stays at stations for scheduled dwell, platform changes and estimated connection waits. No dwell is added where arrival and departure times are identical. Controls change playback speed without changing the forecast duration or price. The simulation is local to the tab and pauses when the page is hidden.

### Metro fares

The importer matches each platform's GTFS `zone_id` to its station, including the shared interchange stations. It joins the ordered origin and destination in `fare_rules.txt` to the BMRCL INR price in `fare_attributes.txt`. The API returns `fare_paise` with rows and columns in `stations` order. Same-station entries are null. Every distinct pair must have one positive fare before a new network is published. The last validated network remains available after a failed refresh.

The displayed amount is the standard one-way fare for the full trip. Transfers incur no additional calculation. Discounted fares, passes and concessions are excluded. The community feed can lag a price revision. The planner shows **Fare unavailable** if an older saved map lacks fares.

## Other sources

The Environment panel stores multi-location weather and CAMS air quality responses from Open-Meteo, with download times, provider grid locations, exact bytes and checksums. The dashboard distinguishes US AQI from pollutant concentrations. [Fields, sample locations and source credits](ENVIRONMENT.md)

The traffic registry entry describes the project-generated `blr-traffic-v1` scenario. Its 12 schematic corridors use assumed capacities and free-flow speeds. The seed, units, time zone and interpretation of congestion are documented in the [traffic study](TRAFFIC.md).

The [catalog](../backend/app/catalog.json) seeds the registry. The [pipeline](PIPELINE.md) ingests Open-Meteo hourly temperature and CAMS PM2.5. The source registry reports ingestion independently of the OpenStreetMap display. The spatial fixture `blr-demo-v1` has two rectangular cells and four synthetic directed segments, with assumed 35 km/h speeds and 600 vehicles/hour capacity. Reproduce it using `python -m app.seed`.

| Input | Intended use and coverage | Access and credit |
| --- | --- | --- |
| OpenStreetMap | Versioned Bengaluru road geometry and topology | ODbL 1.0. Display © OpenStreetMap contributors and link the licence when geometry is integrated. [OSM copyright](https://www.openstreetmap.org/copyright) |
| Open-Meteo weather | Hourly model fields for the Bengaluru grid | Free non-commercial access with rate limits, CC BY 4.0 attribution. Preserve variable units and source model. [Weather API](https://open-meteo.com/en/docs) · [terms](https://open-meteo.com/en/terms) |
| Open-Meteo air quality / CAMS | Gridded pollution estimates over Bengaluru | Credit the relevant CAMS provider and Open-Meteo. Keep the US AQI field and units explicit. [Air quality API](https://open-meteo.com/en/docs/air-quality-api) |

## Acquisition work

### Bengaluru map extract

#### Citywide vector map

The City map, Namma Metro and Traffic intelligence share a locally rendered landscape. Woodlands, fields, parks, waterways and lake edges use the vector features. Textures, shadows and centre markings are illustrative styling. They do not measure tree positions, canopy density or lane counts. At overview scale, Bengaluru and the neighbourhood shortcuts have priority for label placement. Zooming reveals the archive's more detailed labels. Large signs yield to route, station and sensor overlays. Building footprints, display heights and glass materials use the existing building layers.

The citywide view uses versioned OpenFreeMap vector tiles from OpenMapTiles and OpenStreetMap contributors. Its rectangular metro extent runs from 77.34° to 77.90° E and 12.73° to 13.24° N. This includes the urban area and outskirts. The local importer stores tile zooms 7–14, and the renderer magnifies the detailed tiles at street scale. Tile building heights are cartographic display values, which may include provider defaults. For individual source tags use the separate study map. [OpenFreeMap](https://openfreemap.org/) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)

The city map and Locality weather panel request current modelled temperature, humidity, wind and precipitation from the key-free Open-Meteo endpoint. A user may click any point inside the Bengaluru metro bounds, enter coordinates, or choose a named map place. Named places are extracted from the active local OpenFreeMap archive at zoom 14; they are searchable labels, not a definitive administrative list of every neighbourhood. After importing an archive, create its place index from the repository root:

```powershell
node frontend/scripts/index-localities.mjs
```

The generated file is machine-local beneath `data/city-map` and is served by the API for that map revision. If no index exists, map-click and coordinate lookup still work. Open-Meteo may snap a requested coordinate to its model grid; the card reports that grid coordinate and model time in India Standard Time. These are model estimates, not station observations. Live lookup needs internet access. The audited historical pipeline continues to cover its West study point. [Weather documentation](https://open-meteo.com/en/docs) · [Free and commercial access](https://open-meteo.com/en/pricing)

#### Study cells

The operator imports [OSM map data for the two study cells](https://api.openstreetmap.org/api/0.6/map.json?bbox=77.58,12.97,77.60,12.98). Coordinates are west 77.58°, south 12.97°, east 77.60°, north 12.98°. PostGIS archives the original bytes and SHA-256 in `citymap.extract` and clips geometries to the extent. Each feature retains the way ID, version, edit time and extract hash. The GeoJSON includes source credit. Map data © OpenStreetMap contributors, available under the [Open Database Licence](https://www.openstreetmap.org/copyright).

On native Windows, start the database, apply migrations and run from the repository root:

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
Push-Location backend
../.venv/Scripts/python -m app.map_import --fetch
Pop-Location
```

To replay an archived response use `--file PATH` in place of `--fetch`. Reimporting the active extract preserves the archived bytes and feature counts. The source registry records successful import. No API key or tile service is required to draw the imported geometry.

The 7 December 2026 import yielded 1,169 highway ways (including footpaths) and 710 building footprints. Of these, 15 had usable height tags and 88 had tagged floor counts. The twin estimates those heights at 3 metres per level. The other 607 remain flat. The import handles standalone ways. Buildings assembled only from multipolygon relations are outside its coverage. [OSM height](https://wiki.openstreetmap.org/wiki/Key:height) · [OSM building levels](https://wiki.openstreetmap.org/wiki/Key:building:levels)

### Online reference map

The dashboard embeds the standard OpenStreetMap street map for central Bengaluru. The browser loads the online map directly from OpenStreetMap, including its pan and zoom controls. This display makes no changes to the source registry's ingestion timestamp. [Map embedding](https://wiki.openstreetmap.org/wiki/Export#Embeddable_HTML) · [tile usage policy](https://operations.osmfoundation.org/policies/tiles/)

At ingestion time record query parameters, provider issue time when available, access time, original response, licence and checksum. Cache per grid cell and requested interval. Verify terms again before distributing extracts or publishing the application.

The [Indian open-data catalog](https://www.data.gov.in/) is a discovery candidate. Verify a particular dataset's coverage, publisher, terms, timestamp and access before registration. Bengaluru boundary, elevation and historical traffic sources still require dataset-level review. If traffic observations cannot be licensed, use reproducible synthetic demand derived from road attributes and time of day. Persist the generator version and seed. Virtual sensors must use the same explicit synthetic provenance.
