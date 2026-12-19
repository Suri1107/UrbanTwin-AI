from datetime import UTC, datetime

from app.station_weather import closest


def test_nearest_recent_valid_station_and_latest_observation():
    now = datetime(2026, 12, 12, 13, 30, tzinfo=UTC)
    base = dict(icaoId="VOBG", lon=77.663, lat=12.949, temp=24, wspd=4, obsTime=now.timestamp())
    reports = [
        base,
        {**base, "obsTime": base["obsTime"] - 1800, "temp": 25},
        {**base, "icaoId": "VOBL", "lon": 77.704, "lat": 13.205},
    ]
    near = closest(reports, 12.913, 77.484, now)
    assert near["station"] == "VOBG" and near["temperature_c"] == 24
    assert near["wind_kmh"] == 7.4
    assert closest([{**base, "wspd": 0}], 12.913, 77.484, now)["wind_kmh"] == 0
    assert 18 < near["distance_km"] < 22
    assert (
        closest(
            [
                {**base, "obsTime": base["obsTime"] - 6000},
                {**base, "temp": None},
                {**base, "obsTime": base["obsTime"] + 900},
            ],
            12.913,
            77.484,
            now,
        )
        is None
    )
