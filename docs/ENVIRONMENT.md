# Bengaluru environment

Open the local [Environment dashboard](http://127.0.0.1:5173/workspace?view=environment) and sign in. Choose a neighbourhood, search the local map index, or enter latitude and longitude. For a more specific point, click the city map and use its weather button. Read the provider and time in IST above the five values.

## Current conditions

The authenticated `POST /api/v1/environment/current` endpoint requests the selected point from one provider at a time. By default, [Open-Meteo](https://open-meteo.com/en/docs) provides model estimates. The card shows the model grid centre and distance from the selected point. Nearby neighbourhoods can share a grid cell. **Precipitation chance** is a probability in percent. The current conditions card displays the chance only. The API retains precipitation amounts in millimetres for analysis. A 10% chance and 0 mm can occur together. A dash indicates a missing value.

The visible card checks for new data shortly after the next 15-minute sample is due, when the tab becomes visible again and on **Refresh weather**. The API checks units, ranges and the provider clock. It rejects samples older than 30 minutes or more than five minutes ahead. If no fresh response is available, the card identifies an Open-Meteo browser sample less than 24 hours old for that coordinate or a saved hourly study for a matching site. Otherwise it reports the outage. The separate station comparison uses the nearest of HAL (VOBG) and Bengaluru International (VOBL) reporting within 90 minutes. The comparison shows distance, time, temperature and available wind speed converted from knots to km/h. [NOAA airport observations](https://aviationweather.gov/data/api/)

Refresh timing uses the age of the provider sample at the server check. The card retries overdue samples and respects the 30-minute freshness limit. The current Open-Meteo probability takes priority even at zero. The hourly fallback uses the sample time. For cached and archived readings, the precipitation interval ends at the displayed sample time. The archived fallback shows its distance from the selected point and links to its original download. A saved forecast and a new model estimate can differ even for the same hour.

### Local flood vulnerability

The separate **Flood vulnerability** panel checks the chosen coordinate against the [installed Bengaluru vulnerability map](TRAFFIC.md#mapped-vulnerability-and-weather). The signed-in workspace sends the coordinate to `POST /api/v1/environment/vulnerability`. This check uses the local file and works during a weather provider outage. Each match shows the mapped severity, distance to the site centre and published radius. The download time is in IST. Distance is compared before rounding using the same local metre scale as the route planner.

The check covers one point. A neighbourhood name selects its reference coordinate. No matching zone means the point is outside the available buffers. If the layer is missing or invalid, the panel reports unknown exposure and offers a retry. The historical map cannot confirm current flooding. The waterlogging scenario in the saved study is a separate simulation.

### WeatherAPI.com for current conditions

Set `WEATHERAPI_KEY` in the private root `.env` or API service secrets and restart the backend. This takes priority over Google. The dashboard requests [WeatherAPI forecasts](https://www.weatherapi.com/docs/forecast-api/) for the selected coordinates. Temperature, humidity, wind and precipitation come from the current block. Rain chance comes from the forecast hour containing the lookup time. The card reports the distance to the provider's returned location. Nearby selections may share readings.

Each API process caches up to 512 recent results by coordinate and UTC quarter hour. Failed or stale lookups fall back to Open-Meteo. Saved studies still use Open-Meteo. Check both providers' usage terms before deployment, especially the non-commercial restriction on free Open-Meteo. Keep Google demo credentials out of public deployments.

### Optional Google Weather source

With an existing [Google Weather API](https://developers.google.com/maps/documentation/weather/current-conditions) credential, set `GOOGLE_WEATHER_API_KEY` in the private root `.env` file. Leave it unset for the free default. On Windows, restart the API in a fresh PowerShell session after running `. ./scripts/Use-LocalDatabase.ps1 -Role reader` from the repository root. For Compose, recreate the API service. Keep the key out of frontend files and Git.

With no WeatherAPI key, the server tries configured Google Weather first. Missing rain fields stay unavailable so valid temperature and wind readings are preserved. If the request fails validation or the service is unavailable, the card identifies the switch to Open-Meteo. Google readings stay out of browser storage. **Compare on Google** opens a separate search. Location resolution, sampling time, provider models and rounding can all affect agreement with a search result.

## Saved hourly study

Expand **Saved hourly study** to view the five fixed study points, charts, air quality and waterlogging. The archive retains its original coordinates even when a neighbourhood shortcut uses a more recent map pin. The model day, hour, conditions card and hourly chart use Bengaluru time (IST). Each model hour falls on the half hour in IST. For example, the provider’s 01:00 UTC reading appears at 06:30 IST, and its 19:00 UTC reading appears at 00:30 IST on the following day. Line, scatter, bar and area show model values. Pie shows coverage for the selected local day.

On native Windows, the hourly database refresh and the virtual sensor clock each need their worker process running. Follow the weather worker commands below and the [virtual sensor worker instructions](SENSORS.md). The Compose setup runs both services.

| Requested location | Latitude | Longitude |
| --- | ---: | ---: |
| City centre | 12.975 | 77.585 |
| Whitefield | 12.970 | 77.749 |
| Yelahanka | 13.100 | 77.596 |
| Electronic City | 12.844 | 77.664 |
| Kengeri | 12.913 | 77.484 |

Open-Meteo supplies hourly temperature (°C), relative humidity (%), precipitation accumulated over the preceding hour (mm), wind speed (km/h) and wind direction (degrees). The request covers the two previous UTC days, the current day and the next two days. A future hour is a forecast as of the download time. [Open-Meteo weather documentation](https://open-meteo.com/en/docs)

Copernicus Atmosphere Monitoring Service (CAMS) via Open-Meteo supplies the US AQI index and concentrations of PM2.5, PM10, carbon monoxide, nitrogen dioxide and ozone in μg/m³. The comparison marks all points tied for the highest available US AQI at the selected hour. The panel shows the actual model grid centre for each feed. Two requested points can resolve to the same grid cell. [Open-Meteo air quality documentation and CAMS credits](https://open-meteo.com/en/docs/air-quality-api)

For the PM2.5 anomaly check, the dashboard takes the preceding 24 model hours at the selected site. It needs at least 18 available values. It marks a value above the recent range when it exceeds the mean plus the greater of two population standard deviations and 1 μg/m³.

## Reproduce the rainfall scenario

Choose an hour with 0 mm precipitation. Leave sealed surface at 65% and drainage capacity at 8 mm/h. Move **Additional rainfall** to 60 mm. The assumed runoff fraction is 0.25 + 0.65 × 0.65 = 0.6725. The scenario produces 40.35 mm runoff. Subtracting 8 mm drainage over one hour gives 32.35 mm excess, displayed as **32.4 mm · High**. At the same settings the baseline has 0 mm excess. Click a point on the map to inspect the same assumptions with that location’s rainfall.

| Scenario output | Definition |
| --- | --- |
| Runoff | (Provider precipitation + additional rainfall) × (0.25 + 0.65 × sealed fraction) |
| Excess | Greater of zero and runoff minus the assumed one-hour drainage |
| Band | Low for zero excess, elevated for positive excess under 10 mm, high from 10 mm |
| Illustrative speed reduction | 2% per mm of excess, capped at 40% |

The map colours five sample points. Excess represents an assumed water balance over one hour. It cannot determine flood depth, street closures or safe routes. The study lacks surveyed drainage, terrain routing and observed flood outcomes. Missing precipitation yields **Unavailable**. The traffic percentage is a separate what-if calculation.

## Refresh and replay

Run `python scripts/configure_database.py` before starting Compose, including when upgrading an existing checkout. Compose provisions the environmental writer and starts the refresh worker. It checks every five minutes. Each successful feed is eligible for refresh after one hour. A failed feed retains its last usable download and becomes eligible again after five minutes. To request an immediate acquisition, run:

```sh
docker compose run --rm environment-refresh python -m app.environment_ingest --force
```

For native Windows setup, apply migrations and seed the database using the [setup guide](SETUP.md). From the repository root:

```powershell
.venv/Scripts/python scripts/configure_database.py
. ./scripts/Use-LocalDatabase.ps1 -Role admin
Push-Location backend
../.venv/Scripts/python -m app.environment_ingest --prepare-worker
Pop-Location
. ./scripts/Use-LocalDatabase.ps1 -Role environment
Push-Location backend
../.venv/Scripts/python -m app.environment_ingest --watch
```

The dashboard reads locally saved data. On a fresh offline installation the bundled edition covers City centre temperature and PM2.5 only. After a successful online refresh all available fields persist in PostgreSQL. The city map also tries its named location’s cached temperature when an on-demand weather lookup fails.

Choose **Saved edition** to inspect the latest available download per feed at the end of that UTC hour. The API returns the most recent 72 acquisition hours in the picker. Earlier data can be queried with an explicit offset-aware `as_of` timestamp at `/api/v1/environment`. Each feed includes its download time, original URL, SHA-256 digest, model coordinates, hourly values and source ID. Under **Sources and availability**, select **Original provider JSON** for the exact archived bytes. The HTTP ETag carries the same digest.
