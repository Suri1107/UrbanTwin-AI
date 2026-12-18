"""Owner diagnostics. Read only local state, without calling providers."""
from datetime import UTC, datetime
from math import isfinite

from fastapi import HTTPException

from app import metro, observed_traffic
from app.environment_ingest import FIELDS, SITES


def check(name, status, detail, stamp=None):
    return dict(name=name, status=status, detail=detail, stamp=stamp)


def age_check(name, stamp, now, limit, detail, action):
    if not stamp:
        return check(name, "Missing", action)
    age = (now - stamp).total_seconds()
    if age < -60:
        return check(name, "Invalid", "Future timestamp. Check the system clock.", stamp)
    if age > limit:
        return check(name, "Stale", action, stamp)
    return check(name, "Current", detail, stamp)


def model_check(feed, row, now):
    name = "Weather model" if feed == "weather" else "Air quality model"
    stamp = row.get("fetched_at")
    if row.get("ok") is False:
        return check(name, "Failed", "Refresh failed. Check the environment worker and provider.", stamp)
    result = age_check(name, stamp, now, 4500, "", "Check the hourly environment worker.")
    if result["status"] != "Current":
        return result
    hour = now.strftime("%Y-%m-%dT%H:00")
    missing = invalid = 0
    affected = []
    for site in SITES:
        before = missing + invalid
        loc = row["locations"].get(site, {})
        times = loc.get("times", [])
        index = times.index(hour) if hour in times else None
        for field, (_, _, low, high) in FIELDS[feed].items():
            series = loc.get("values", {}).get(field, [])
            value = series[index] if index is not None and index < len(series) else None
            if value is None:
                missing += 1
            elif (type(value) not in (float, int) or not isfinite(value)
                  or value < low or (high is not None and value > high)):
                invalid += 1
        if missing + invalid > before:
            affected.append(site)
    if affected:
        return check(name, "Invalid" if invalid else "Incomplete",
                     f"{missing} missing, {invalid} outside range this hour · " + ", ".join(affected), stamp)
    return check(name, "Current", f"{len(SITES)} sites · All {len(FIELDS[feed])} fields in range this hour", stamp)


def model(query, feed, now):
    rows = query("""
        SELECT d.fetched_at, d.locations, r.ok FROM (SELECT :feed AS feed) f
        LEFT JOIN environment.refresh r ON r.feed=f.feed
        LEFT JOIN LATERAL (SELECT fetched_at, locations FROM environment.downloads
          WHERE feed=f.feed ORDER BY fetched_at DESC, id DESC LIMIT 1) d ON true
    """, {"feed": feed})
    return model_check(feed, rows[0], now)


def sensors(query, now):
    rows = query("SELECT emitted_at,tick FROM iot.frames ORDER BY tick DESC LIMIT 1")
    row = rows[0] if rows else {}
    return age_check("Virtual sensors", row.get("emitted_at"), now, 30,
                     f"Simulated frame {row.get('tick')}", "Check the five-second simulation worker.")


def pipeline(query):
    rows = query("SELECT status,started_at,finished_at FROM urban.pipeline_runs ORDER BY id DESC LIMIT 1")
    if not rows:
        return check("Historical pipeline", "Idle", "No study runs recorded.")
    row = rows[0]
    return check("Historical pipeline", row["status"].capitalize(),
                 "Last study run · Manual schedule", row["finished_at"] or row["started_at"])


def transit():
    doc, stale = metro.saved_network(metro.directory())
    if not doc:
        return check("Metro timetable", "Missing", "Open Namma Metro to fetch the timetable.")
    return check("Metro timetable", "Stale" if stale else "Current",
                 "Open Namma Metro to refresh." if stale else f"{len(doc['stations'])} stations · Daily check",
                 doc["checked_at"])


def traffic(now):
    name = "Bus speed observations"
    cache = observed_traffic._cache.copy()
    if "item" not in cache:
        return check(name, "Idle", "On demand · No route lookup on this process yet.")
    if cache["item"] is None:
        return check(name, "Failed", "Last lookup failed. Retry a current traffic route.")
    stamp = datetime.fromtimestamp(cache["item"][0], UTC)
    return age_check(name, stamp, now, observed_traffic.MAX_AGE,
                     "On demand · Bengaluru bus speeds only", "Request a new current traffic route.")


def route_stats(samples):
    groups = {}
    for status, elapsed, path, stamp in samples:
        group = groups.setdefault(path, dict(path=path, count=0, errors=0, last_error=None, times=[]))
        group["count"] += 1
        group["times"].append(elapsed)
        if status >= 500:
            group["errors"] += 1
            group["last_error"] = stamp
    for group in groups.values():
        times = sorted(group.pop("times"))
        group["p95"] = times[(95 * len(times) - 1) // 100]
    return sorted(groups.values(), key=lambda g: (-g["errors"], -g["p95"]))


def weather_summary(result):
    # Retain no user, location, grid or measurement values.
    name = "Current weather lookup"
    if result is None:
        return check(name, "Failed", "Last provider lookup failed. Retry current weather.", datetime.now(UTC))
    missing = [title for field, title in (("chance", "rain chance"), ("amount", "rain amount"))
               if result.get(field) is None]
    status, detail = "Current", result["provider"]
    if result.get("google_unavailable"):
        status, detail = "Fallback", "Google incomplete or unavailable · " + detail
    if missing:
        status, detail = "Incomplete", detail + " · Missing " + ", ".join(missing)
    return check(name, status, detail, datetime.fromisoformat(result["time"]))


def last_lookup(summary, now):
    if not summary:
        return check("Current weather lookup", "Idle", "No lookup on this process yet.")
    if (now - summary["stamp"]).total_seconds() > 1800:
        return check(summary["name"], "Idle", "No recent lookup. Request current weather.", summary["stamp"])
    return summary


def diagnostics(query, samples, weather=None):
    now = datetime.now(UTC)
    checks = []
    for label, run in [
        ("Weather model", lambda: model(query, "weather", now)),
        ("Air quality model", lambda: model(query, "air", now)),
        ("Virtual sensors", lambda: sensors(query, now)),
        ("Current weather lookup", lambda: last_lookup(weather, now)),
        ("Metro timetable", transit),
        ("Bus speed observations", lambda: traffic(now)),
        ("Historical pipeline", lambda: pipeline(query)),
    ]:
        try:
            checks.append(run())
        except (HTTPException, KeyError, IndexError, ValueError, TypeError, AttributeError, OverflowError):
            checks.append(check(label, "Unavailable", "Could not verify local data. Inspect the source."))
    return {"checked_at": now, "checks": checks, "routes": route_stats(samples)}
