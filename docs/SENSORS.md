# Virtual sensor network

The [admin sensor network](http://127.0.0.1:5173/admin?view=sensors) pairs each simulated device with a real reference photograph. Select a device to see the photo, source and licence. Local files in `frontend/public/sensors` use the Wikimedia Commons credits in `frontend/src/instrumentPhotos.json`. The images illustrate instrument types and do not document installations at the simulated coordinates.

Open the [sensor dashboard](http://127.0.0.1:5173/workspace?view=sensors) and sign in. Select an instrument for its last received value, sampling interval, coordinates and history. **Locate on city map** opens its position. Each marker links back to the matching instrument. The seven positions belong to the two central Bengaluru study cells.

![Bengaluru virtual instrument network](images/sensor-network.png)

## Follow a missing reading

Select **Traffic volume**. Its West gate loop normally samples once per simulated minute. In the first 24-minute cycle it last reports at 05:34 IST on 8 December. Minutes 05:35–05:39 have no samples. At 05:36 two intervals have elapsed and the detector opens an offline alert. At 05:40 it receives a new reading and closes the alert. The chart leaves gaps, the history slider reports **No sample** and the last-received card keeps its timestamp.

| Instrument | Units | Default sampling period |
| --- | --- | --- |
| Traffic volume | vehicles/min | 1 simulated minute |
| Vehicle speed | km/h | 1 minute |
| PM2.5 | μg/m³ | 1 minute |
| Temperature | °C | 2 minutes |
| Humidity | % | 2 minutes |
| Rainfall rate | mm/h | 1 minute |
| Water level | cm | 3 minutes |

The generator uses version `blr-iot-v1` and seed 19. Typical values are scaled from a stable hash of the seed, instrument ID and simulation minute. Controlled failures repeat every 24 simulated minutes. The speed instrument sends −5 km/h at minutes 12 and 13, which triggers a fault and preserves the raw value. A PM2.5 reading of 95 μg/m³ at minutes 17 and 18 crosses the scenario threshold of 80. It triggers an anomaly. Each alert retains its first detection and recovery times. Changing the sampling period changes which simulated events an instrument captures.

## Run the clock

Compose starts the **virtual-sensors** worker with the database-backed app. On initial setup the seed stores 24 simulated minutes. The worker adds one simulated minute every five seconds of runtime. The clock resumes from the last committed tick after a restart. The dashboard labels the simulation time in IST and flags a clock that has stopped advancing. Already saved history is available offline. Neither feeds nor keys are required.

For native Windows, follow the [database setup](DATABASE.md) and apply migrations and seed data. Provision the restricted worker after upgrading, even if it was previously used for weather. From the repository root:

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
Push-Location backend
../.venv/Scripts/python -m alembic upgrade head
../.venv/Scripts/python -m app.seed
../.venv/Scripts/python -m app.environment_ingest --prepare-worker
Pop-Location
. ./scripts/Use-LocalDatabase.ps1 -Role environment
Push-Location backend
../.venv/Scripts/python -m app.sensor_engine --watch
```

The restricted worker can execute the rate-limited database clock function. API readers can only retrieve its saved output. As an operator, change an instrument’s period from 1 to 10 simulated minutes. For example:

```sh
docker compose run --rm migrate python -m app.sensor_engine --configure virtual-temp --minutes 3
```

The change takes effect at the next generated tick. The sampling schedule aligns to multiples of the period from simulation start. Past frames retain their original configuration. The database keeps all saved frames, raw readings and alert intervals. Disk use grows while the clock runs.

## Inspect the evidence

- `GET /api/v1/sensors` returns the latest tick, generator version, simulated time, actual emission time, instrument locations, sampling periods and last received readings.
- `GET /api/v1/sensors/virtual-volume/history?through=23&minutes=24` reproduces the first offline interval. Use `virtual-speed` or `virtual-pm25` to inspect the fault or anomaly. An empty reading means that instrument emitted no sample in that minute.
- `GET /api/v1/sensors/events?after=23` streams each subsequent committed frame as a server-sent event. Reconnecting clients send `Last-Event-ID` to continue after the last delivered frame. The clock advances independently of the number of open dashboards.
- With the app and worker running, `python scripts/verify_sensor_stream.py` verifies fresh ticks and reconnect through the web proxy. The restore check fingerprints instruments, configuration, events, raw samples and alerts.
