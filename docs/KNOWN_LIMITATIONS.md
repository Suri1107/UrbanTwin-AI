# Known limitations

- The route planner uses a separately installed city map and directed road index. **Now** uses past-hour BMTC bus medians on matching roads when the optional TomTom integration is absent. Bus stops and sparse samples affect speed. Grey means unknown. Local car travel times are simulated. See [traffic coverage](TRAFFIC.md).

- The daily pipeline covers temperature and PM2.5 at one reference point in the West study cell. A UTC daily mean may use fewer than 24 hours. The Environment panel separately archives weather and air quality at five model points. Nearby locations may share the same model grid.
- The citywide map uses a rectangular metro extent, WebGL and the roads and buildings available in OpenStreetMap. Extrusion heights may include tile-provider estimates. The provenance-rich study view covers two cells and estimates missing heights at 3 metres per tagged floor.
- Traffic covers a fixed four-week synthetic scenario on 12 schematic corridors. Capacities, speeds and demand profiles are assumptions. The simulation assigns demand between each corridor's own endpoints, not an observed citywide origin–destination matrix; results must not be interpreted as a real routing forecast. The separate sensor network simulates seven instruments in two study cells. Its clock advances during worker runtime and its outage and fault examples repeat every 24 simulated minutes.
- City locality search depends on a generated place-name index from the active local vector-map archive. A map click or coordinate entry covers any point inside the metro bounds without that index. Open-Meteo reports gridded model estimates; nearby requested points can share a provider grid cell and current values can differ from a physical weather station.
- The landing illustration is architectural concept geometry. It carries no real building heights, road coordinates or city boundary.
- The pipeline keeps the first valid value per source, zone and hour and flags revisions for review. New provider acquisitions require an operator or externally scheduled CLI command.
- Demo accounts expire after 24 hours. Email verification, password recovery and public hosting are outside this local release.
- The native workspace runs offline once dependencies are installed. Provider links, Swagger UI assets, first-time installs and container pulls require network access.
- Weather and CAMS fields are spatial model estimates. The scope and uncertainty of the input must travel with every future chart, prediction and report.
- Traffic forecasting and waterlogging estimates are educational experiments. Emergency alerts, evacuation and municipal operations require qualified authorities and validated systems.
