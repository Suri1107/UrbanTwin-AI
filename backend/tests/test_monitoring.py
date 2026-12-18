from datetime import UTC, datetime, timedelta

from app.monitoring import FIELDS, SITES, diagnostics, last_lookup, model_check, route_stats, weather_summary

NOW = datetime(2026, 12, 18, 12, 42, tzinfo=UTC)


def test_weather_summary_keeps_only_provider_health():
    data = dict(time=NOW.isoformat(), provider="Open-Meteo", chance=0, amount=0,
                google_unavailable=True, grid=[12, 77])
    summary = weather_summary(data)
    assert summary["status"] == "Fallback" and "grid" not in summary
    assert last_lookup(summary, NOW + timedelta(hours=1))["status"] == "Idle"
    assert weather_summary({**data, "chance": None})["status"] == "Incomplete"
    assert weather_summary(None)["status"] == "Failed"


def test_model_alerts():
    values = {key: [0] for key in FIELDS["weather"]}
    locations = {site: {"times": ["2026-12-18T12:00"], "values": values.copy()} for site in SITES}
    row = dict(fetched_at=NOW, ok=True, locations=locations)
    assert model_check("weather", row, NOW)["status"] == "Current"
    assert model_check("weather", row, NOW + timedelta(hours=2))["status"] == "Stale"
    assert model_check("weather", row, NOW - timedelta(hours=1))["status"] == "Invalid"
    locations["Kengeri"]["values"]["relative_humidity_2m"] = [101]
    assert model_check("weather", row, NOW)["status"] == "Invalid"
    locations["Kengeri"]["values"]["relative_humidity_2m"] = [None]
    alert = model_check("weather", row, NOW)
    assert alert["status"] == "Incomplete" and "Kengeri" in alert["detail"]
    row["ok"] = False
    assert model_check("weather", row, NOW)["status"] == "Failed"


def test_routes_and_failure_isolation():
    rows = route_stats([(401, 200, "/a", NOW), (503, 31, "/b", NOW), (200, 1, "/b", NOW)])
    assert rows[0] == dict(path="/b", count=2, errors=1, last_error=NOW, p95=31)
    assert rows[1]["errors"] == 0
    checks = diagnostics(lambda *args: [], [])["checks"]
    assert checks[0]["status"] == "Unavailable"
    assert checks[2]["status"] == "Missing"
    assert checks[-1]["status"] == "Idle"
