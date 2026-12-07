# Bengaluru traffic study

The study contains 8,064 synthetic hourly records across 12 directional corridors, from 9 November through 6 December 2026 inclusive. Each record belongs to one road and one local hour in Asia/Kolkata. Nine named locations anchor the schematic corridor lines. The sector assigned to each corridor is used for regional comparisons.

## Explore a simulated rush hour

Open [Traffic intelligence](http://127.0.0.1:5173/workspace?view=traffic) and choose **Try a demo** if prompted. Select **Indiranagar → Whitefield**, set the date to **4 December 2026**, and compare 03:00 with 18:00 IST. In this scenario demand rises from 231 to 1,810 vehicles per hour and speed falls from 45.0 to 11.7 km/h. The 18:00 speed loss is 74% of the assumed 45 km/h free-flow speed.

Select any corridor on the schematic or in the dropdown. The map, bottleneck ranking and four sector averages share the selected day and hour. The corridor chart shows hourly values for that day or daily averages for the full study. Expand **Hourly records** to check individual values. On the city map, **Synthetic traffic** shows the last study day's 18:00 snapshot. Selecting a dashed corridor links to its traffic history.

## Reproduce the data

Compose applies migration `0005_traffic` and runs `python -m app.seed` during setup. Native installations use the same migration and seed procedure in the [database guide](DATABASE.md). The seed runs inside a transaction, retains existing rows, and recreates missing hours. The scenario stores generator version `commute-v1`, seed `707`, time zone and date bounds in `traffic.scenarios`. Hourly records in `urban.traffic_observations` carry the source ID `blr-traffic-v1` and origin `synthetic`.

The generator combines each corridor’s assumed hourly capacity and demand multiplier with a daily profile. The commute peaks centre on 09:00 and 18:00 IST. Weekend commute amplitudes are 60% of weekday amplitudes. A deterministic factor between 0.92 and 1.08 is derived from the seed, road ID and local timestamp. Demand is rounded to whole vehicles per hour and can exceed the assumed capacity. [Generator and corridor assumptions](../backend/app/traffic_seed.py)

The speed formula is `free-flow speed / (1 + 0.55 × (demand / capacity)^4)`, rounded to 0.1 km/h. Speed loss is `100 × (1 − speed / free-flow speed)`. The map bins it at 0%, 20%, 40% and 60%. The dashboard ranks bottlenecks by speed loss and flags severe simulated congestion at 60% or above. Peak comparisons use the six hourly records beginning at 08, 09, 10, 17, 18 and 19 IST. Off-peak comparisons use the other 18. Period and sector averages weight each included record equally.
