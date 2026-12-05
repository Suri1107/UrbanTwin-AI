# Data sources

The version-controlled [catalog](../backend/app/catalog.json) drives the API and the visible registry. All three entries are planned inputs. Their last-ingestion timestamps are empty. The running app uses this metadata offline.

| Input | Intended use and coverage | Access and credit |
| --- | --- | --- |
| OpenStreetMap | Versioned Bengaluru road geometry and topology | ODbL 1.0. Display © OpenStreetMap contributors and link the licence when geometry is integrated. [OSM copyright](https://www.openstreetmap.org/copyright) |
| Open-Meteo weather | Hourly model fields for the Bengaluru grid | Free non-commercial access with rate limits, CC BY 4.0 attribution. Preserve variable units and source model. [Weather API](https://open-meteo.com/en/docs) · [terms](https://open-meteo.com/en/terms) |
| Open-Meteo air quality / CAMS | Gridded pollution estimates over Bengaluru | Credit the relevant CAMS provider and Open-Meteo. Keep the US AQI field and units explicit. [Air quality API](https://open-meteo.com/en/docs/air-quality-api) |

## Acquisition work

At ingestion time record query parameters, provider issue time when available, access time, original response, licence and checksum. Cache per grid cell and requested interval. Verify terms again before distributing extracts or publishing the application.

The [Indian open-data catalog](https://www.data.gov.in/) is a discovery candidate. Verify a particular dataset's coverage, publisher, terms, timestamp and access before registration. Bengaluru boundary, elevation and historical traffic sources still require dataset-level review. If traffic observations cannot be licensed, use reproducible synthetic demand derived from road attributes and time of day. Persist the generator version and seed. Virtual sensors must use the same explicit synthetic provenance.
