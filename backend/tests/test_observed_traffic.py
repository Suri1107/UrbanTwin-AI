"""Only fresh same-direction readings may colour a current local route."""

import json
from io import BytesIO

import pytest
from app import observed_traffic as traffic

NOW = 1797175900
A, B = (77.50, 12.93), (77.51, 12.93)


def feature(a=A, b=B, **values):
    data = {
        "speed_kmph_now": 12,
        "free_flow_kmph": 20,
        "buses_last_hour": 5,
        "congestion_basis": "now",
        "from_stop": "West",
        "to_stop": "East",
    }
    return {
        "geometry": {"type": "LineString", "coordinates": [a, b]},
        "properties": {**data, **values},
    }


def document(*features):
    return {
        "city": "bengaluru",
        "when": "now",
        "now_window_min": 60,
        "freshness": {"source_updated": NOW - 300, "ok": True},
        "features": list(features),
    }


def route(a=A, b=B):
    return {
        "parts": [{"level": "Moderate", "speed": 26, "metres": 1084, "points": [a, b]}],
        "level": "Moderate",
        "minutes": 4,
    }


def test_directional_matching_splits_long_edges_and_preserves_distance():
    features = [
        feature(A, (77.503, 12.93)),
        feature((77.503, 12.93), (77.506, 12.93), speed_kmph_now=16),
        feature((77.506, 12.93), (77.508, 12.93), speed_kmph_now=20),
        feature(B, A, speed_kmph_now=22),
    ]
    _, cells = traffic.build_index(document(*features), NOW)
    trip = route()
    traffic.match_route(trip, cells)
    assert [p["level"] for p in trip["parts"]] == ["Heavy", "Moderate", "Light", "Route"]
    assert 835 < trip["covered_m"] < 890
    assert trip["estimated_level"] == "Moderate" and trip["minutes"] == 4
    assert sum(p["metres"] for p in trip["parts"]) == pytest.approx(1084)
    assert trip["parts"][0]["points"][0] == A and trip["parts"][-1]["points"][-1] == B
    assert all(x["points"][-1] == y["points"][0] for x, y in zip(trip["parts"], trip["parts"][1:]))
    reverse = route(B, A)
    traffic.match_route(reverse, cells)
    assert reverse["covered_m"] == 1084
    assert reverse["parts"][0]["bus_kmh"] == 22


def test_reject_unsupported_readings_and_cross_streets():
    _, cells = traffic.build_index(document(
        feature(B, A),
        feature((77.505, 12.91), (77.505, 12.95)),
        feature((77.5, 12.9303), (77.51, 12.9303)),
        feature(buses_last_hour=2),
        feature(speed_kmph_now=None),
        feature(free_flow_kmph=0),
        feature(congestion_basis="typical"),
        {},
    ), NOW)
    trip = route()
    traffic.match_route(trip, cells)
    assert trip["covered_m"] == 0
    assert len(trip["parts"]) == 1 and trip["parts"][0]["level"] == "Route"
    assert "speed" not in trip["parts"][0]


@pytest.mark.parametrize("age", [1201, -180])
def test_bad_clock(age):
    with pytest.raises(ValueError):
        traffic.build_index(document(feature()), NOW + age - 300)


def test_citywide_cache_expires_and_offline_is_unknown(monkeypatch):
    monkeypatch.setattr(traffic, "_cache", {})
    clock = NOW
    calls = []

    def read(req, timeout):
        calls.append(req.full_url)
        if len(calls) > 1:
            raise OSError("offline")
        return BytesIO(json.dumps(document(feature())).encode())

    monkeypatch.setattr(traffic, "time", lambda: clock)
    monkeypatch.setattr(traffic, "urlopen", read)
    current = traffic.observe({"routes": [route(), route(B, A)]})
    assert current["bus_feed"]["updated"] is not None
    assert current["routes"][0]["parts"][0]["buses"] == 5
    assert current["routes"][1]["covered_m"] == 0
    assert traffic.snapshot() and calls == [traffic.URL]
    clock += 245
    failed = traffic.observe({"routes": [route()]})
    assert failed["bus_feed"]["updated"] is None
    assert failed["routes"][0]["parts"][0]["level"] == "Route"
    assert traffic.snapshot() is None and len(calls) == 2
