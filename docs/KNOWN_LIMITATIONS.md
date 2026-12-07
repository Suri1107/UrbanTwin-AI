# Known limitations

- Historical modelled temperature and PM2.5 cover one reference point in the West study cell. The citywide map can also look up current modelled temperature at its named neighbourhoods. A UTC daily mean may use fewer than 24 hours when coverage is partial.
- The citywide map uses a rectangular metro extent, WebGL and the roads and buildings available in OpenStreetMap. Extrusion heights may include tile-provider estimates. The provenance-rich study view covers two cells and estimates missing heights at 3 metres per tagged floor.
- Traffic covers a fixed four-week synthetic scenario on 12 schematic corridors. Capacities, speeds and demand profiles are assumptions. Live traffic measurements, street-level routing and sensor pipelines remain future work.
- The landing illustration is architectural concept geometry. It carries no real building heights, road coordinates or city boundary.
- The pipeline keeps the first valid value per source, zone and hour and flags revisions for review. New provider acquisitions require an operator or externally scheduled CLI command.
- Demo accounts expire after 24 hours. Email verification, password recovery and public hosting are outside this local release.
- The native workspace runs offline once dependencies are installed. Provider links, Swagger UI assets, first-time installs and container pulls require network access.
- Weather and CAMS fields are spatial model estimates. The scope and uncertainty of the input must travel with every future chart, prediction and report.
- Traffic forecasting and waterlogging estimates are educational experiments. Emergency alerts, evacuation and municipal operations require qualified authorities and validated systems.
