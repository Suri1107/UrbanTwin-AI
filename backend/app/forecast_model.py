"""One-hour traffic demand features, regression tree and evaluation."""

from datetime import timedelta
from math import sqrt
from statistics import fmean

HOUR = timedelta(hours=1)
FEATURES = [
    "local_hour",
    "weekday",
    "capacity",
    "last_hour",
    "last_day",
    "last_week",
    "previous_3h_mean",
    "same_hour_profile",
]
METHODS = ("persistence", "weekly", "profile", "tree")


def features(history, target, capacity):
    """Only consult this corridor's hours strictly before the target."""

    def lag(hours):
        return history[target - hours * HOUR]

    prior = [
        lag(24 * i)
        for i in range(1, 8)
        if ((target - timedelta(days=i)).weekday() < 5) == (target.weekday() < 5)
    ]
    return [
        target.hour,
        target.weekday(),
        capacity,
        lag(1),
        lag(24),
        lag(168),
        fmean(lag(i) for i in (1, 2, 3)),
        fmean(prior),
    ]


def fit_tree(rows, depth):
    """CART least-squares splits on residuals from the trailing same-hour profile."""
    mean = fmean(y for x, y in rows)
    if depth == 0 or len(rows) < 64:
        return {"mean": mean}
    total = sum(y for x, y in rows)
    best_gain = 0.0
    split = None
    for col in range(len(FEATURES)):
        ordered = sorted((x[col], y) for x, y in rows)
        left = 0.0
        for i, (v, y) in enumerate(ordered[:-1], 1):
            left += y
            right_count = len(rows) - i
            if i < 32 or right_count < 32 or v == ordered[i][0]:
                continue
            gain = (
                i
                * right_count
                / len(rows)
                * (left / i - (total - left) / right_count) ** 2
            )
            if gain > best_gain:
                best_gain = gain
                split = (col, (v + ordered[i][0]) / 2)
    if split is None:
        return {"mean": mean}
    col, cut = split
    return {
        "feature": col,
        "cut": cut,
        "left": fit_tree([(x, y) for x, y in rows if x[col] <= cut], depth - 1),
        "right": fit_tree([(x, y) for x, y in rows if x[col] > cut], depth - 1),
    }


def predict(tree, x):
    while "feature" in tree:
        tree = tree["left" if x[tree["feature"]] <= tree["cut"] else "right"]
    return max(0, x[-1] + tree["mean"])


def metrics(records, method):
    actual = [r["actual"] for r in records]
    errors = [r[method] - r["actual"] for r in records]
    squared = sum(e * e for e in errors)
    avg = fmean(actual)
    variation = sum((y - avg) ** 2 for y in actual)
    return {
        "n": len(records),
        "mae": fmean(abs(e) for e in errors),
        "rmse": sqrt(squared / len(records)),
        "r2": 1 - squared / variation if variation else None,
    }
