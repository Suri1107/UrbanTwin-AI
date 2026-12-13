"""The same two endpoints may have different exposures on different paths."""

import json
from datetime import datetime

from app import route_conditions as rc
from app.import_flood_sites import normalize
from app.routing import Trip

A = (77.50, 12.98)
B = (77.60, 12.98)
SITE = {
    "name": "Crossing",
    "point": [77.55, 12.9804],
    "radius": 60,
    "severity": "Moderate",
}


def test_import_checks_bounds_radius_and_repeated_coordinates():
    base = {
        "Vulnerable_Locations": "Crossing",
        "Longitude": 77.55,
        "Latitude": 12.9804,
        "Vulnerable_Buffer_radius": 60,
        "Vulnerability_Type": "Moderate",
    }
    fields = [
        base,
        dict(base, Latitude=11),
        dict(base, Vulnerable_Buffer_radius=None),
        dict(base, Vulnerability_Type="Severe", Vulnerable_Buffer_radius=35),
        {},
    ]
    assert normalize(json.dumps({"features": [{"attributes": x} for x in fields]})) == [
        {**SITE, "severity": "Severe"}
    ]


def test_intersects_middle_of_long_edge_once_and_orders_by_drive_direction():
    second = {**SITE, "point": [77.56, 12.98], "name": "Other"}
    hits = rc.nearby([A, B, A], [second, SITE])
    assert [h["name"] for h in hits] == ["Crossing", "Other"]
    assert hits[0]["gap_m"] == 44 and hits[0]["at_km"] == 5.42
    assert rc.nearby([B, A], [SITE, second])[0]["name"] == "Other"
    assert not rc.nearby([A, (77.55, 13.01), B], [SITE])


def test_trip_weather_and_exposure_follow_selected_geometry(monkeypatch):
    weather = {
        "id": 1,
        "locations": {
            k: {
                "grid": [y, x],
                "times": ["2026-12-13T04:00", "2026-12-13T05:00"],
                "values": {"temperature_2m": [24, 25], "precipitation": [rain, 3]},
            }
            for k, x, y, rain in [
                ("Centre", 77.55, 12.98, 0),
                ("North", 77.55, 13.01, 11),
            ]
        },
    }
    trip = Trip(start=A, end=B, hour=9)
    result = {
        "time": "2026-12-13T10:00:00+05:30",
        "routes": [
            {"parts": [{"points": [A, B]}]},
            {
                "parts": [
                    {"points": [A, (77.55, 13.01)]},
                    {"points": [(77.55, 13.01), B]},
                ]
            },
        ],
    }
    monkeypatch.setattr(
        rc, "flood_sites", lambda: {"sites": [SITE], "source": "fixture"}
    )
    direct, detour = rc.enrich(result, trip, lambda sql: [weather])["routes"]
    assert direct["weather"][1]["rain"] == 0
    assert detour["weather"][1]["rain"] == 11
    assert len(direct["flood_sites"]) == 1 and detour["flood_sites"] == []
    assert (
        rc.sample_weather(
            (77.8, 13.2), weather, datetime.fromisoformat(result["time"]), None
        )
        is None
    )
    monkeypatch.setattr(rc, "flood_sites", lambda: None)
    missing = rc.enrich(result, trip, lambda sql: [])["routes"][0]
    assert missing["flood_sites"] is None and missing["weather"] == [None, None, None]
