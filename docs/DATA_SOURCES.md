# Data sources

The version-controlled [catalog](../backend/app/catalog.json) seeds the database registry. All three external inputs await their first ingestion. The additional spatial dataset `blr-demo-v1` is a hand-defined synthetic test network at Bengaluru coordinates. It has two rectangular cells and four straight directed segments, with assumed 35 km/h speeds and 600 vehicles/hour capacity. Reproduce it with `python -m app.seed` from the backend directory. The geometry does not represent surveyed streets or administrative boundaries.

| Input | Intended use and coverage | Access and credit |
| --- | --- | --- |
| OpenStreetMap | Versioned Bengaluru road geometry and topology | ODbL 1.0. Display © OpenStreetMap contributors and link the licence when geometry is integrated. [OSM copyright](https://www.openstreetmap.org/copyright) |
| Open-Meteo weather | Hourly model fields for the Bengaluru grid | Free non-commercial access with rate limits, CC BY 4.0 attribution. Preserve variable units and source model. [Weather API](https://open-meteo.com/en/docs) · [terms](https://open-meteo.com/en/terms) |
| Open-Meteo air quality / CAMS | Gridded pollution estimates over Bengaluru | Credit the relevant CAMS provider and Open-Meteo. Keep the US AQI field and units explicit. [Air quality API](https://open-meteo.com/en/docs/air-quality-api) |

## Acquisition work

The dashboard embeds the standard OpenStreetMap street map for central Bengaluru. The browser loads the online map directly from OpenStreetMap, including its pan and zoom controls. This display makes no changes to the source registry's ingestion timestamp. [Map embedding](https://wiki.openstreetmap.org/wiki/Export#Embeddable_HTML) · [tile usage policy](https://operations.osmfoundation.org/policies/tiles/)

At ingestion time record query parameters, provider issue time when available, access time, original response, licence and checksum. Cache per grid cell and requested interval. Verify terms again before distributing extracts or publishing the application.

The [Indian open-data catalog](https://www.data.gov.in/) is a discovery candidate. Verify a particular dataset's coverage, publisher, terms, timestamp and access before registration. Bengaluru boundary, elevation and historical traffic sources still require dataset-level review. If traffic observations cannot be licensed, use reproducible synthetic demand derived from road attributes and time of day. Persist the generator version and seed. Virtual sensors must use the same explicit synthetic provenance.
