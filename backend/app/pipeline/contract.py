"""Compare archived provider documents against the supported hourly contract."""
import json

from .provider import records


def inspect_schema(feed, download):
    try:
        data = json.loads(download.body)
    except (ValueError, RecursionError):
        return ["Invalid JSON document"]
    if not isinstance(data, dict):
        return ["Expected one object at the root"]
    changes = []
    for name in ("latitude", "longitude", "utc_offset_seconds", "timezone", "hourly", "hourly_units"):
        if name not in data:
            changes.append("Missing " + name)
    baseline = {"latitude", "longitude", "utc_offset_seconds", "timezone", "hourly",
                "hourly_units", "generationtime_ms", "timezone_abbreviation", "elevation"}
    changes.extend("Added " + k[:70] for k in sorted(data.keys() - baseline)[:10])
    for name in ("hourly", "hourly_units"):
        obj = data.get(name)
        if not isinstance(obj, dict):
            changes.append(name + " must be an object")
            continue
        for key in ("time", feed.key):
            if key not in obj:
                changes.append(f"Missing {name}.{key}")
            elif name == "hourly":
                arr = obj[key]
                if not isinstance(arr, list):
                    changes.append(f"{name}.{key} must be an array")
                elif any(v is not None and type(v) not in ((str,) if key == "time" else (int, float)) for v in arr):
                    changes.append(f"Unexpected item type in {name}.{key}")
        changes.extend(f"Added {name}." + k[:70] for k in sorted(obj.keys() - {"time", feed.key})[:10])
    units = data.get("hourly_units")
    expected = "°C" if feed.key == "temperature_2m" else "μg/m³"
    if isinstance(units, dict) and units.get(feed.key) != expected:
        changes.append(f"Changed unit for {feed.key} (expected {expected})")
    try:
        next(records(feed, download))
    except (ValueError, TypeError) as exc:
        changes.append(str(exc)[:140])
    return changes
