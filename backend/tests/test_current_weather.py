"""Current and historical weather use different clocks and precipitation units."""

import json
import os
from datetime import UTC, datetime

import pytest
from app import current_weather as wx
from app import route_conditions
from app.main import create_app
from db_fixture import isolated_database
from fastapi import HTTPException
from fastapi.testclient import TestClient

POINT = wx.Location(latitude=12.923, longitude=77.4843)
NOW = datetime(2026, 12, 13, 6, 21, tzinfo=UTC)


def document(now):
    return {
        "utc_offset_seconds": 0,
        "latitude": 12.90,
        "longitude": 77.49,
        "current_units": {**wx.FIELDS, "time": "unixtime", "interval": "seconds"},
        "current": {
            "time": int(now.timestamp()) - 300,
            "interval": 900,
            "temperature_2m": 25.3,
            "relative_humidity_2m": 59,
            "wind_speed_10m": 9.3,
            "wind_direction_10m": 247,
            "precipitation": 0,
            "precipitation_probability": 24,
        },
    }


def test_normalized_point_and_precipitation(monkeypatch):
    def fetch(url, params):
        assert url == wx.METEO
        assert (params["latitude"], params["longitude"]) == (12.923, 77.4843)
        assert set(params["current"].split(",")) == set(wx.FIELDS)
        return document(NOW)

    monkeypatch.setattr(wx, "read", fetch)
    s = wx.meteo(POINT, NOW)
    assert (s["temperature"], s["humidity"], s["speed"], s["chance"], s["amount"]) == (
        25.3,
        59,
        9.3,
        24,
        0,
    )
    assert s["interval_seconds"] == 900 and 2 < s["grid_km"] < 3
    assert datetime.fromisoformat(s["time"]).timestamp() == NOW.timestamp() - 300


@pytest.mark.parametrize(
    "damage",
    ["stale", "future", "wrong grid", "humidity", "wind units", "chance", "rain"],
)
def test_reject_invalid_or_stale_samples(monkeypatch, damage):
    doc = document(NOW)
    if damage == "stale":
        doc["current"]["time"] -= 3600
    if damage == "future":
        doc["current"]["time"] += 3600
    if damage == "wrong grid":
        doc["latitude"] = 13.6
    if damage == "humidity":
        doc["current"]["relative_humidity_2m"] = 101
    if damage == "wind units":
        doc["current_units"]["wind_speed_10m"] = "mph"
    if damage == "chance":
        doc["current"]["precipitation_probability"] = -1
    if damage == "rain":
        doc["current"]["precipitation"] = -1
    monkeypatch.setattr(wx, "read", lambda *_: doc)
    with pytest.raises(ValueError):
        wx.meteo(POINT, NOW)


def test_weather_hourly_fallback_preserves_zero(monkeypatch):
    doc = document(NOW)
    stamp = int(NOW.timestamp()) // 3600 * 3600
    doc["current"].update(relative_humidity_2m=None, precipitation=None, precipitation_probability=None)
    doc["hourly_units"] = wx.FIELDS
    doc["hourly"] = dict(time=[stamp, stamp+3600], relative_humidity_2m=[52,63],
                         precipitation_probability=[22,0], precipitation=[0.3,2])
    monkeypatch.setattr(wx, "read", lambda *_: doc)
    sample = wx.meteo(POINT,NOW)
    assert (sample["humidity"],sample["chance"],sample["amount"]) == (52,0,0.3)
    assert sample["interval_seconds"] == 3600
    assert datetime.fromisoformat(sample["chance_end"]).timestamp() == stamp + 3600
    doc["current"]["precipitation_probability"] = 42
    current = wx.meteo(POINT, NOW)
    assert current["chance"] == 42 and current["chance_end"] is None


def test_weatherapi_local_hour_cache_and_fallback(monkeypatch):
    wx._forecast.cache_clear()
    monkeypatch.setenv("WEATHERAPI_KEY", "test-only")
    monkeypatch.setenv("GOOGLE_WEATHER_API_KEY", "unused")
    calls = []

    def read(url, params):
        now = datetime.now(UTC)
        if url == wx.METEO:
            return document(now)
        assert url == wx.WEATHERAPI and params["key"] == "test-only"
        calls.append(params["q"])
        if len(calls) > 1:
            raise OSError()
        stamp = int(now.timestamp())
        return {
            "location": {"lat": 12.9, "lon": 77.49},
            "current": {"last_updated_epoch": stamp, "temp_c": 25, "humidity": 61,
                        "wind_kph": 11, "precip_mm": 0},
            "forecast": {"forecastday": [{"hour": [
                {"time_epoch": stamp - 3700, "chance_of_rain": 80},
                {"time_epoch": stamp - 120, "chance_of_rain": 0},
            ]}]},
        }

    monkeypatch.setattr(wx, "read", read)
    first = wx.current_weather(POINT)
    assert first["provider"] == "WeatherAPI.com" and first["chance"] == 0
    assert first["amount"] == 0 and "test-only" not in str(first)
    assert wx.current_weather(POINT)["speed"] == 11 and len(calls) == 1
    other = wx.current_weather(wx.Location(latitude=12.94, longitude=77.5))
    assert other["provider"] == "Open-Meteo" and other["weatherapi_unavailable"]
    wx._forecast.cache_clear()


def test_optional_google_and_no_mixing(monkeypatch):
    key = "test-only"
    monkeypatch.setenv("GOOGLE_WEATHER_API_KEY", key)

    def google(url, params, secret):
        assert (
            url == wx.GOOGLE
            and secret == key
            and params["location.latitude"] == POINT.latitude
        )
        return {
            "currentTime": datetime.now(UTC).isoformat(),
            "temperature": {"degrees": 26.4, "unit": "CELSIUS"},
            "relativeHumidity": 51,
            "wind": {"speed": {"value": 11, "unit": "KILOMETERS_PER_HOUR"}},
            "precipitation": {
                "probability": {"percent": 18},
                "qpf": {"quantity": 0, "unit": "MILLIMETERS"},
            },
        }

    monkeypatch.setattr(wx, "read", google)
    s = wx.current_weather(POINT)
    assert key not in json.dumps(s)
    assert (s["temperature"], s["humidity"], s["speed"], s["chance"], s["amount"]) == (
        26.4,
        51,
        11,
        18,
        0,
    )

    def partial(url, params, secret):
        doc = google(url, params, secret)
        doc["precipitation"]["qpf"] = None
        return doc

    monkeypatch.setattr(wx, "read", partial)
    partial_sample = wx.current_weather(POINT)
    assert partial_sample["provider"] == "Google Weather"
    assert partial_sample["amount"] is None and partial_sample["chance"] == 18
    assert partial_sample["temperature"] == 26.4 and partial_sample["speed"] == 11

    def fallback(url, *args):
        if url == wx.GOOGLE:
            raise OSError()
        doc = document(datetime.now(UTC))
        doc["current"]["precipitation_probability"] = None
        return doc

    monkeypatch.setattr(wx, "read", fallback)
    s = wx.current_weather(POINT)
    assert s["provider"] == "Open-Meteo" and s["google_unavailable"]
    assert s["chance"] is None and s["humidity"] == 59
    monkeypatch.setattr(wx, "read", lambda *_: {})
    with pytest.raises(HTTPException) as failed:
        wx.current_weather(POINT)
    assert failed.value.status_code == 503


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS"
)
def test_authenticated_point_weather(monkeypatch):
    monkeypatch.delenv("GOOGLE_WEATHER_API_KEY", raising=False)
    monkeypatch.setattr(wx, "read", lambda *_: document(datetime.now(UTC)))
    with (
        isolated_database(monkeypatch),
        TestClient(
            create_app(), headers={"X-UrbanTwin-Request": "workspace"}
        ) as client,
    ):
        url = "/api/v1/environment/current"
        assert client.post(url, json=POINT.model_dump()).status_code == 401
        layer_url = "/api/v1/environment/vulnerability"
        assert client.post(layer_url, json=POINT.model_dump()).status_code == 401
        client.post("/api/v1/auth/demo")
        layer = {
            "source": "fixture",
            "retrieved_at": NOW.isoformat(),
            "sites": [{"point": [POINT.longitude, POINT.latitude], "radius": 10}],
        }
        monkeypatch.setattr(route_conditions, "flood_sites", lambda: layer)
        match = client.post(layer_url, json=POINT.model_dump())
        assert match.json()["sites"][0]["gap_m"] == 0
        assert match.headers["cache-control"] == "no-store"
        assert client.post(layer_url, json={"latitude": 10, "longitude": 80}).status_code == 422
        monkeypatch.setattr(route_conditions, "flood_sites", lambda: None)
        assert client.post(layer_url, json=POINT.model_dump()).status_code == 503
        assert (
            client.post(url, json={"latitude": 10, "longitude": 80}).status_code == 422
        )
        response = client.post(url, json=POINT.model_dump())
        assert response.headers["cache-control"] == "no-store"
        assert response.json()["chance"] == 24
