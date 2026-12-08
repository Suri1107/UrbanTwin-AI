# One-hour Bengaluru traffic demand forecast

Open [Predictive analytics](http://127.0.0.1:5173/workspace?view=predictions), choose **Try a demo**, then select **Indiranagar → Whitefield**, **4 December 2026** and **18:00 IST**. The synthetic scenario recorded 1,810 vehicles/hour. The fitted profile predicted 1,852.7 and the weekly baseline predicted 1,807. Use the hour slider or select a flagged hour to inspect another forecast.

![Hourly demand and two forecasts on the Indiranagar to Whitefield corridor](images/forecast-demand.png)

## Data and forecast horizon

The experiment uses 8,064 generated demand observations from the `commute-v1` scenario, seed 707, across 12 schematic corridors. Each forecast estimates the next hour using information through the previous hour. All splits apply to all corridors together. Dates are inclusive in IST.

| Stage | Dates in 2026 | Corridor-hours | Use |
| --- | --- | ---: | --- |
| Warm-up | Nov 9–15 | 2,016 | Supply a full week of prior observations |
| Train | Nov 16–25 | 2,880 | Fit residual corrections |
| Validation | Nov 26–29 | 1,152 | Choose tree depth and calibrate the anomaly cutoff |
| Test | Nov 30–Dec 6 | 2,016 | Score the frozen forecast in chronological order |

At each target hour, lags and rolling features use the observed past, including earlier test observations once those hours have elapsed. This reproduces consecutive one-hour forecasts. The study also stores an experimental prediction for the following hour, 7 December at 00:00 IST. There is no actual demand label for that final prediction.

## Forecasts compared

The persistence baseline repeats the last hour. The weekly baseline repeats the same hour seven days earlier. The trailing profile averages the same local hour from the preceding seven days, matching weekdays with weekdays and weekends with weekends.

The trained forecast adds a least-squares regression tree correction to the trailing profile. Training fits errors between that profile and generated demand. Candidate splits use local hour, weekday, assumed road capacity, demand lags of 1, 24 and 168 hours, a trailing three-hour mean and the profile. The split search maximizes reduction in squared residual error, with at least 32 training examples per leaf. Negative demand forecasts are clipped to zero. The tree is deterministic. Weather inputs were omitted because the traffic scenario has no matched weather history throughout the training period.

| Maximum depth | Validation MAE (vehicles/hour) |
| ---: | ---: |
| 0 | 23.888 |
| 2 | 23.968 |
| 4 | 23.924 |
| 6 | 24.099 |

Depth zero had the lowest validation MAE. It produces one fitted mean correction from training. The test week was scored after that choice.

| Method | Test MAE (vehicles/hour) | Test RMSE (vehicles/hour) | Test R² |
| --- | ---: | ---: | ---: |
| Previous hour | 155.456 | 215.165 | 0.7361 |
| Same hour last week | 30.338 | 46.236 | 0.9878 |
| Trailing hourly profile | 24.449 | 36.028 | 0.9926 |
| Fitted profile | 24.455 | 36.026 | 0.9926 |

MAE is the mean absolute error. RMSE gives more weight to large errors. R² compares squared errors with variation around the evaluation set mean. The trailing profile had the lowest test MAE. Most of the gain over the weekly baseline came from averaging comparable days. The trained correction had little effect. Peak and off-peak errors for each road are available in the dashboard. Peak hours begin at 08:00–10:00 and 17:00–19:00 IST inclusive.

## Anomaly and congestion interpretation

A test observation is flagged when its absolute fitted forecast error exceeds the nearest-rank 95th percentile of validation errors. The threshold was 73.24993 vehicles/hour and 132 of 2,016 test hours exceeded it. These flags identify unusually large forecast errors within the generated study. There are no verified incident labels for measuring detection accuracy. The separate Environment and Sensor network panels retain their PM2.5 and instrument-health checks.

For the next hour, the [traffic study](TRAFFIC.md) speed formula converts predicted demand and assumed capacity into illustrative speed loss. The dashboard reports that percentage separately from the evaluated demand target. Real traffic predictive accuracy is untested.

## Reproduce and inspect

Compose migrates, seeds and trains automatically. On a native Windows checkout with the database running, start at the repository root:

```powershell
. ./scripts/Use-LocalDatabase.ps1 -Role admin
Push-Location backend
../.venv/Scripts/python -m alembic upgrade head
../.venv/Scripts/python -m app.seed
../.venv/Scripts/python -m app.train_forecast
Pop-Location
```

The training job fingerprints sorted input records including road metadata, source version and seed. The model version includes the pipeline revision and input hash. Repeating the job with the same inputs reuses the saved version. The model registry holds its training timestamp and metrics. PostgreSQL stores the fitted tree, feature specification, split boundaries, validation candidates, test predictions and final-hour input features. Readers can infer the next study hour from this archive offline.

- `GET /api/v1/predictions` returns the latest trained model ID, input SHA-256, source, road IDs, chronological split counts and evaluation results.
- `GET /api/v1/predictions/{model_id}/{road_id}` returns the selected version’s held-out comparison and anomalies, issue time, target time, next-hour demand and implied speed loss.
- The forecast tests recompute every held-out score from saved predictions. They also change the last test label in a disposable database and confirm that the tree, validation metrics and anomaly threshold stay identical.
