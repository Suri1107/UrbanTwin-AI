# Bengaluru traffic study

## Plan a drive

Open [Traffic intelligence](http://127.0.0.1:5173/workspace?view=traffic) and set A and B anywhere inside the Bengaluru map. Click the map twice, select locality suggestions or paste latitude and longitude and press Enter. You can also choose a point on **City map** and follow **Plan a drive from this point**. Select **Find routes** once. Changing a point, switching direction or changing the departure hour recalculates the trip. **New trip** clears the pins and returns to the city view. **Check this trip in Google Maps** sends the endpoints to Google when you open the link. Google can choose a different route.

Choose a route card or click a pale purple alternative on the map to compare time, distance, traffic, mapped flood vulnerability and saved weather. On overlapping sections a click inspects the selected route. Clicking off the routes moves a pin. The shortcut for fewer mapped sites compares the returned options only. The count cannot establish which route is safer.

## Current Bengaluru observations

Leave **Departure** on **Now · IST**. The default local planner colours each alternative with [Reclaim City's observed BMTC bus speeds](https://api.reclaim.city/docs/) from the last 60 minutes. No account or private key is required. The API calls [one citywide feed](https://api.reclaim.city/traffic/v1/bengaluru/speeds?when=now&min_buses=3&limit=20000) without trip coordinates. The speed layer is transient and does not change the archived study. The source timestamp is shown in IST. The visible planner refreshes after four minutes and checks again when a hidden tab returns after that deadline. **Refresh speeds** also rechecks the current route. A backend process shares one snapshot for up to four minutes, retries failed downloads after one minute, and rejects source data more than 20 minutes old.

Each matched portion uses the median speed on a stop-to-stop link with at least three buses in the past hour. Free flow is the provider’s 90th percentile of hourly median speeds. UrbanTwin computes the slowdown as `1 − median / free flow`. Green is below 20%, amber starts at 20% and red starts at 40%. Select a section to see the stops, sample size and speeds. Bus dwell time and traffic signals affect the readings. **Car journey times, delay and the quickest local path still use the simulation.** A bus slowdown cannot establish current car speed, a closure or its cause.

The server samples the connected path at intervals of at most 20 m. It selects the closest observed line within 18 m and 30 degrees of travel direction, then rejects matches shorter than 35 m. Geometry matching can confuse nearby service roads and flyovers. Route coverage is matched distance divided by connected route distance. Grey sections have insufficient evidence. If the source fails the route stays grey.

Each card previews the route from A to B. The unreported distance is the sum of its grey stretches. Partial coverage near the extremes appears as `<1%` or `>99%`. The observed time comes from the provider. **Checked** is the time the server checked the snapshot, which may have come from its cache. Both times use IST. A snapshot nearing the 20-minute limit triggers an earlier refresh.

The bus comparison shortcut uses metres before rounding. It adds all unreported distance on each alternative to its observed heavy distance. The best such total must beat the selected route’s observed heavy distance by at least one metre. For example, if the selected route has 4 km of red and another has 1 km of red and 2 km of grey, the shortcut shows at least 1 km less heavy slowdown. With 4 km of grey instead, the planner flags the uncertainty and leaves the choice to you. A shorter time in the simulation does not guarantee less congestion.

## Locate a delay

Read the A–B strip from left to right. Its colours follow the selected route in travel order. The summary gives the distance affected by each traffic level. Red marks heavy sections, amber marks moderate traffic and green marks light traffic in the simulation. Blue numbered circles belong to the flood study. Other routes are muted. A light overall rating can include short heavy stretches.

Select a segment on the map, the strip or the section list to zoom to that section. Each entry gives the distance range from the connected start, and when available the nearest indexed name within 1.2 km of its midpoint. This name is a reference point, not a street address. The local simulation also gives estimated speed and extra seconds. Select **All sections** to see every stretch or **Show full route** to reset the zoom. Click off the selected line to reposition a pin.

The comparison shortcut selects the returned alternative with the least distance in heavy traffic when it improves on the current selection. The quickest route may be different. Try the same endpoints at 02:00 and 18:00 to compare simulated departures.

### Install local routing

After the [native dependencies](SETUP.md), database migration and seed are ready, run these commands from the repository root with the virtual environment active. Use Node 22.13 or newer. Skip the download if the local archive is already installed. Rebuild both indexes whenever you replace the archive.

```powershell
Push-Location backend
python -m app.import_city_tiles
python -m app.import_flood_sites
Pop-Location
npm --prefix frontend ci
node frontend/scripts/index-localities.mjs
node frontend/scripts/index-roads.mjs
node frontend/scripts/index-roads.mjs --walking
```

Metro Guide uses separate distance-based Dijkstra searches on the directed road index and bidirectional walking index. Walking includes mapped paths, excludes motorways, trunk roads and ramps, and assumes 4.5 km/h. Vehicle estimates use indexed speeds capped at 25 km/h plus estimated junction waits. Neither estimate includes the distance between a pin and its nearest connected vertex, pickup delays or live traffic. Shared access vertices and missing coverage can leave a mode unavailable.

Directions are inferred from bearing changes of at least 35 degrees. Start and Next move through the route manually. Simplified map tiles can miss pedestrian restrictions, entrances, crossings and turn rules. Verify local conditions.

The API and Compose read the active edition in `data/city-map`. The generated files stay local. Restart the API after rebuilding the street index. The router uses OpenFreeMap vector tiles derived from [OpenStreetMap](https://www.openstreetmap.org/copyright) via OpenMapTiles. Its coverage extends from 77.34° to 77.90° E and 12.73° to 13.24° N. The graph includes streets reachable in both directions through central Bengaluru. The index restores junctions where a ground-level road endpoint matches a through road on the rounded tile grid. This extra step excludes bridges, tunnels, ramps, motorways and elevated or underground layers. The index respects encoded one-way directions and excludes private or prohibited access where tagged. Display tiles simplify intersections, can omit streets or turn restrictions and may join separate levels. Use the map for exploration. Confirm directions with a navigation service before travelling.

### Mapped vulnerability and weather

The optional flood import saves the public [Bengaluru Flood Vulnerable Zones layer](https://www.arcgis.com/home/item.html?id=fe3318bb1afe4a75a14bc10e9982644c) by vrb627_ut_austin, ArcGIS, locally with its URL, original bytes, retrieval time and SHA-256 digest. No licence was listed on the item. The dataset stays out of the repository. The import accepts named Moderate or Severe sites in bounds with radii up to 1,000 m. Coincident points retain the larger radius and higher vulnerability. The December 2026 import yielded 191 points from the 2023 layer.

Every route is checked against the published buffers using distance from the site to the closest point on each line segment in a local metre approximation. The list is ordered by distance along the route. Blue markers and circles show locations and buffers. Selecting a row zooms in. These are historical vulnerability indicators. There is no live flood or road closure feed. Zero intersections or missing data cannot establish road conditions.

The start, halfway point by path length and destination use the nearest saved Open-Meteo model grid within 12 km. **Now** shows the last available model hour no later than the request. For a study hour, the app uses the latest available sample in the corresponding IST clock hour, which can be from an earlier day. Each sample links to its source and displays the grid distance and timestamp. Traffic and weather are separate datasets.

The route panel labels the flood map and hourly weather with separate download times. **Check current weather** opens the [locality view](ENVIRONMENT.md#current-conditions) for the exact start, route midpoint or destination in another tab. This works even when no archived sample matches. The link carries longitude and latitude in the URL fragment. Changing alternatives updates the midpoint. Opening a link triggers the point lookup and its independent vulnerability check.

### Distance and delay

The route endpoint requires a demo or registered session and the workspace request header. Each API process keeps up to 32 shortest paths and 16 sets of simulated alternatives in memory for the active graph. The keys use snapped street vertices and the simulated speed factors where applicable. Replacing the index invalidates the cache. The cache holds only street edges. Each request still checks the session, reads the current study values, matches the flood layer and samples the saved weather. Live traffic requests always contact the configured provider.

The local planner snaps each point to a connected vertex within 800 m and reports both gaps. If a pin is farther away, users can opt into a 3 km search. Gaps are excluded from distance, traffic and flood checks. Bidirectional Dijkstra minimises summed edge length. A second search minimises estimated travel time. A final search multiplies the cost of previously used edges by 2.5 to seek another alternative. The planner discards candidates with at least 95% shared distance against an earlier route. Reported durations exclude the search penalty.

Study hours use **simulated** flows. The mean synthetic speed loss for the sector and hour supplies the baseline. The following road and junction adjustments are modelling assumptions. There is no calibration against measured queues.

- Set `f = max(0.1, 1 − loss / 100)`, `pressure = 1 / f − 1` and `load = min(1, (pressure / 0.55)^0.25)`. The demand exponent follows the seed formula below.
- An edge takes `free seconds × (1 + multiplier × pressure) + junction seconds × load`. The multipliers for motorway, trunk, primary, secondary, tertiary, residential and service roads are 0.18, 0.29, 0.38, 0.50, 0.56, 0.48 and 0.55. Both directions of the travel-time search charge the wait at the original directed edge’s destination.
- Count distinct adjacent vertices at the junction. Fewer than three incur no wait. Three or more arms rated at least 32 km/h incur 18 seconds if any arm reaches 38 km/h, otherwise 10. Other junctions with four or more arms incur 5 seconds if any arm reaches 32 km/h and 3 seconds otherwise. Remaining three-arm junctions incur 1 second.
- Group consecutive edges until at least 200 m, absorbing a final remainder under 80 m. Calculate speed loss as one minus free-flow time divided by estimated time. Light means below 20%, moderate starts at 20% and heavy starts at 40%. Merge adjacent stretches of the same level. The overall rating uses summed times across the entire route. Distances round independently.

### Optional traffic provider

Set `TOMTOM_API_KEY` in the root's ignored `.env` file. For native Windows startup, dot-source `. ./scripts/Use-LocalDatabase.ps1 -Role reader` again and restart the API. For Compose, recreate the API service. Keep this key on the server. With a key, **Now · IST** sends both points to the [TomTom Routing API](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) and requests up to two alternatives. Minor, moderate, major (heavy) and indefinite delays use the provider’s severity. Overlaps use the highest reported magnitude. Blue-grey sections have no reported classification and their speed is unknown. Section distances are estimated from the supplied geometry scaled to the provider's total distance. The overall rating compares incident-aware and free-flow durations. Select the Dijkstra button to inspect the local shortest path separately. If a key or usable response is missing, the planner labels local estimates as simulated. An explicit study hour always stays local.

## Historical corridor explorer

Expand **Explore the synthetic corridor study** below the map to inspect the data behind the hourly model.

The study contains 8,064 synthetic hourly records across 12 directional corridors, from 9 November through 6 December 2026 inclusive. Each record belongs to one road and one local hour in Asia/Kolkata. Nine named locations anchor the schematic corridor lines. The sector assigned to each corridor is used for regional comparisons.

## Explore a simulated rush hour

Open [Traffic intelligence](http://127.0.0.1:5173/workspace?view=traffic) and choose **Try a demo** if prompted. Select **Indiranagar → Whitefield**, set the date to **4 December 2026**, and compare 03:00 with 18:00 IST. In this scenario demand rises from 231 to 1,810 vehicles per hour and speed falls from 45.0 to 11.7 km/h. The 18:00 speed loss is 74% of the assumed 45 km/h free-flow speed.

Select any corridor on the schematic or in the dropdown. The map, bottleneck ranking and four sector averages share the selected day and hour. The corridor chart shows hourly values for that day or daily averages for the full study. Expand **Hourly records** to check individual values. On the city map, **Synthetic traffic** shows the last study day's 18:00 snapshot. Selecting a dashed corridor links to its traffic history.

## Reproduce the data

Compose applies migration `0005_traffic` and runs `python -m app.seed` during setup. Native installations use the same migration and seed procedure in the [database guide](DATABASE.md). The seed runs inside a transaction, retains existing rows, and recreates missing hours. The scenario stores generator version `commute-v1`, seed `707`, time zone and date bounds in `traffic.scenarios`. Hourly records in `urban.traffic_observations` carry the source ID `blr-traffic-v1` and origin `synthetic`.

The generator combines each corridor’s assumed hourly capacity and demand multiplier with a daily profile. The commute peaks centre on 09:00 and 18:00 IST. Weekend commute amplitudes are 60% of weekday amplitudes. A deterministic factor between 0.92 and 1.08 is derived from the seed, road ID and local timestamp. Demand is rounded to whole vehicles per hour and can exceed the assumed capacity. [Generator and corridor assumptions](../backend/app/traffic_seed.py)

The speed formula is `free-flow speed / (1 + 0.55 × (demand / capacity)^4)`, rounded to 0.1 km/h. Speed loss is `100 × (1 − speed / free-flow speed)`. The map bins it at 0%, 20%, 40% and 60%. The dashboard ranks bottlenecks by speed loss and flags severe simulated congestion at 60% or above. Peak comparisons use the six hourly records beginning at 08, 09, 10, 17, 18 and 19 IST. Off-peak comparisons use the other 18. Period and sector averages weight each included record equally.
