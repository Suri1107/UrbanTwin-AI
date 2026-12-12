# Data sources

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
