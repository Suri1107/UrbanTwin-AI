# Known limitations

- Milestone 1 serves metadata. Geographic extracts, weather values, air-quality readings, city KPIs and sensors await ingestion.
- The landing illustration is architectural concept geometry. It carries no real building heights, road coordinates or city boundary.
- PostgreSQL/PostGIS, account management, ownership controls and persistent user data are scheduled for subsequent milestones. The current read-only catalog and liveness API are intended for loopback development.
- The native workspace runs offline once dependencies are installed. Provider links, Swagger UI assets, first-time installs and container pulls require network access.
- Weather and CAMS fields are spatial model estimates. The scope and uncertainty of the input must travel with every future chart, prediction and report.
- Traffic forecasting and waterlogging estimates are educational experiments. Emergency alerts, evacuation and municipal operations require qualified authorities and validated systems.
