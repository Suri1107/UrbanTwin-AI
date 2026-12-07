# Known limitations

- Modelled temperature and PM2.5 cover one reference point in the synthetic West study cell. A UTC daily mean may use fewer than 24 hours when coverage is partial.
- The geospatial twin covers two rectangular study cells. It imports OSM road ways and standalone building outlines. Mapped ways can be individual sections of a street or pedestrian path. Building heights derived from floor counts assume 3 metres per level. Routing topology, traffic and sensor pipelines are future work.
- The landing illustration is architectural concept geometry. It carries no real building heights, road coordinates or city boundary.
- The pipeline keeps the first valid value per source, zone and hour and flags revisions for review. New provider acquisitions require an operator or externally scheduled CLI command.
- Demo accounts expire after 24 hours. Email verification, password recovery and public hosting are outside this local release.
- The native workspace runs offline once dependencies are installed. Provider links, Swagger UI assets, first-time installs and container pulls require network access.
- Weather and CAMS fields are spatial model estimates. The scope and uncertainty of the input must travel with every future chart, prediction and report.
- Traffic forecasting and waterlogging estimates are educational experiments. Emergency alerts, evacuation and municipal operations require qualified authorities and validated systems.
