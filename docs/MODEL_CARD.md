# Traffic demand forecast

**Stage:** design, Milestone 10. No fitted model or measured predictive performance exists in the foundation.

Predict the next hourly traffic volume per road. Start with persistence and a weekly seasonal baseline, then evaluate a tree-based regressor. Document the input dataset, units, coverage, source, generation seed and model version.

Construct lag and rolling-window features from records available before the forecast cutoff. Split by time across all roads together. Fit transformations only on the training window, select parameters on validation, and report MAE, RMSE and R² on the held-out test period where meaningful. Save split boundaries, counts, feature schema and versioned model artifacts with metrics. Compare error by road and peak period.

If the input is synthetic, the evaluation measures generalization within the generator. Model predictions must carry that limitation in the API, dashboard and exports.
