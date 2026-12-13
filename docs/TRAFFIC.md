# Bengaluru traffic study

## Plan a drive

Open [Traffic intelligence](http://127.0.0.1:5173/workspace?view=traffic), type two localities or place pins A and B, then select **Find routes**. You can also choose a point on **City map** and follow **Plan a drive from this point**. Try Kengeri to Whitefield at 18:00 IST. Pick any alternative to highlight it. If another path saves time, the shortcut selects that path. **Check this trip in Google Maps** sends the endpoints to Google when you open the link. Google can choose a different route.

### Install local routing

After the [native dependencies](SETUP.md), database migration and seed are ready, run these commands from the repository root with the virtual environment active. Use Node 22.13 or newer. Skip the download if the local archive is already installed. Rebuild both indexes whenever you replace the archive.

```powershell
Push-Location backend
python -m app.import_city_tiles
Pop-Location
npm --prefix frontend ci
node frontend/scripts/index-localities.mjs
node frontend/scripts/index-roads.mjs
```

The API and Compose read the active edition in `data/city-map`. The generated files stay local. The router uses OpenFreeMap vector tiles derived from [OpenStreetMap](https://www.openstreetmap.org/copyright) via OpenMapTiles. Its coverage extends from 77.34° to 77.90° E and 12.73° to 13.24° N. The graph includes streets reachable in both directions through central Bengaluru. Only shared map vertices connect streets. The index respects encoded one-way directions and excludes private or prohibited access where tagged. Display tiles simplify intersections, can omit streets or turn restrictions and may join separate levels. Use the map for exploration. Confirm directions with a navigation service before travelling.

### Distance and delay

The local planner snaps each point to a connected vertex within 800 m and reports both gaps. The displayed distance excludes those gaps. Bidirectional Dijkstra minimises summed edge length. A second search minimises estimated travel time. A final search multiplies the cost of previously used edges by 2.5 to seek another alternative. The planner discards candidates with at least 95% shared distance against an earlier route. Reported durations exclude the search penalty.

Study hours use **simulated** flows. The router averages historical synthetic speed loss by hour and sector, then applies it to each street's assumed free-flow speed. Assumptions range from 15 km/h on service streets to 75 km/h on motorways. A route's speed loss is one minus free-flow time divided by estimated time. Light means below 20%, moderate starts at 20% and heavy starts at 40%. The study cannot detect current queues, road closures or local incidents.

### Optional traffic provider

Set `TOMTOM_API_KEY` in the root's ignored `.env` file. For native Windows startup, dot-source `. ./scripts/Use-LocalDatabase.ps1 -Role reader` again and restart the API. For Compose, recreate the API service. Keep this key on the server. With a key, **Now · IST** sends both points to the [TomTom Routing API](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) and requests up to two alternatives. Blue shows the provider path and red marks reported traffic sections. The app compares the provider's incident-aware and free-flow durations. Select the Dijkstra button to inspect the local shortest path separately. If a key or usable response is missing, the planner labels local estimates as simulated. An explicit study hour always stays local.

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
