# Simulation methodology

**Stage:** implemented in Milestone 11. The workspace displays saved baseline and scenario results for the synthetic traffic study.

The first implementation uses the versioned `blr-traffic-v1` network: 12 directed, schematic study corridors and the hourly vehicle counts stored for the selected day. These are not citywide OSM routes or observed origin–destination journeys. Each corridor's demand is assigned between its own directed endpoints. The traffic source seed, source version, engine version, date and scenario configuration are stored with each account-owned run.

For each hour the engine calculates a baseline and scenario using four deterministic assignment rounds. In each round one quarter of every corridor's trips is routed on the then-lowest-time path; costs update between rounds. The volume-delay curve is `free-flow minutes × (1 + 0.55 × (assigned volume / capacity)^4)`. Capacity is in vehicles/hour and free-flow speed is in km/hour. Closed directed links are removed. The implementation records routed and unreachable trips separately and stores all 24 hourly baseline and outcome frames for replay and JSON download.

| Scenario | Parameter change | Compare to baseline |
| --- | --- | --- |
| Closure | Remove selected directed corridor and reassign its endpoint demand | Routed and unreachable trips, alternative-path assignments, speed and travel time |
| Demand surge | Scale all hourly corridor volumes by the selected percentage | Utilization, bottlenecks and mean time |
| Heavy rainfall | Apply assumed intensity-dependent speed and capacity reductions uniformly | Travel time and experimental sector runoff excess |
| Improvement | Increase selected corridor capacity | Reassigned flows, utilization and delay |

Rainfall lowers capacity by 0.6% per mm/h up to 40% and speed by 0.5% per mm/h up to 35%. Its separate illustrative runoff calculation assumes 65% sealed surface and 8 mm/h drainage. The surface-water number does not predict flood depth or route safety. A surge multiplies each corridor's hourly input by the selected percentage and rounds to whole trips. Capacity improvement changes only the selected corridor. The map, chart, playback slider, comparison table and JSON export use the same saved 24-hour result.

Scenario replay is deterministic for equal source data, parameters and engine version. Because the network has 12 directed corridors and lacks external OD matrices, arbitrary trips, lanes and observed capacity, results are a reproducible portfolio simulation rather than a traffic forecast or city route planner. Baseline and outcome are calculated on the same selected day. Equal-demand accounting is `demand = routed + unreachable`; “alternative-path trips” counts assignment events across four rounds and is not an additional disjoint trip total.
