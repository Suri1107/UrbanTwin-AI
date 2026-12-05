# Simulation methodology

**Stage:** design for Milestone 11. The current foundation displays no simulation results.

Build a directed road graph from a versioned OSM extract. Use distance, free-flow speed and an explicitly attributed or assumed capacity per directed segment. Generate origin–destination demand with a saved seed. Compute a baseline route allocation and persist inputs, assumptions and graph version.

For the first model, use shortest-time paths with deterministic incremental assignment and a documented volume-delay curve. Store demand in vehicles per hour, road capacity in vehicles per hour and travel time in seconds. Record unreachable trips separately. Disclose sensitivity to missing lanes, speeds, capacity assumptions and demand sampling.

| Scenario | Parameter change | Compare to baseline |
| --- | --- | --- |
| Closure | Remove selected directed edge and reassign demand | Affected paths, unreachable trips and total time |
| Demand surge | Scale origin–destination volumes by chosen percentage | Utilization, bottlenecks and mean time |
| Heavy rainfall | Apply documented intensity-dependent speed and capacity factors | Travel time and experimental waterlogging score |
| Improvement | Increase selected segment capacity | Reassigned flows and delay |

Acceptance requires identical outputs for equal inputs, conservation of routed plus unreachable demand, an unchanged zero-effect scenario and honest treatment of disconnected networks. Persist configuration, result and baseline so playback and reports can reproduce the comparison.
