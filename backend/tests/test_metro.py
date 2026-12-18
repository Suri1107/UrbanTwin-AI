import io
import json
from datetime import datetime, timedelta
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from app import metro
from app.main import create_app


def archive(*, end="20991231", lon="77.55", parent="mid", arrival="24:02:00"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as z:
        z.writestr("feed_info.txt", "feed_version,feed_start_date,feed_end_date\n"
                   f"example,20200101,{end}\n")
        z.writestr("routes.txt", "route_id,agency_id,route_type,route_color,route_long_name\n"
                   "purple,bmrcl,1,991199,Purple Line\ngreen,bmrcl,1,008833,Green Line\n")
        z.writestr("calendar.txt", "service_id,start_date,end_date\na,20200101,20991231\n")
        z.writestr("trips.txt", "trip_id,route_id,service_id,direction_id,shape_id\n"
                   "p,purple,a,0,one\ng,green,a,0,two\nr,purple,a,1,three\np2,purple,a,0,one\n")
        z.writestr("stops.txt", "stop_id,stop_name,stop_lon,stop_lat,parent_station,zone_id\n"
                   "w,West,77.5,13,,A\nmid,Central,77.55,13,,\np1,Platform,77.55,13,mid,B\n"
                   f"p2,Platform,77.55,13,{parent},B\ns,South,77.55,12.95,,C\n")
        z.writestr("fare_attributes.txt", "agency_id,fare_id,price,currency_type\n"
                   "bmrcl,local,10.00,INR\nbmrcl,long,15.50,INR\n")
        z.writestr("fare_rules.txt", "fare_id,origin_id,destination_id\n"
                   "local,A,B\nlocal,B,A\nlocal,B,C\nlocal,C,B\nlong,A,C\nlong,C,A\n")
        z.writestr("stop_times.txt", "trip_id,stop_id,stop_sequence,arrival_time,departure_time\n"
                   f"p,p1,2,{arrival},{arrival}\np,w,1,23:59:00,23:59:00\n"
                   "p2,p1,2,24:12:00,24:12:00\np2,w,1,24:09:00,24:09:00\n"
                   "r,p1,1,06:00:00,06:00:00\nr,w,2,06:04:00,06:04:00\n"
                   "g,p2,1,06:00:00,06:00:00\ng,s,2,06:05:00,06:05:00\n")
        z.writestr("frequencies.txt", "trip_id,headway_secs\ng,480\n")
        z.writestr("transfers.txt", "from_stop_id,to_stop_id,transfer_type,min_transfer_time\n"
                   "p1,p2,2,180\n")
        z.writestr("shapes.txt", "shape_id,shape_pt_lon,shape_pt_lat,shape_pt_sequence\n"
                   "one,77.5,13,1\none,77.53,12.999,2\none,77.55,13,3\n"
                   f"two,{lon},13,1\ntwo,77.55,12.95,2\n")
    return stream.getvalue()


def test_validates_geometry_interchanges_coverage_and_expiry(monkeypatch):
    now = datetime(2026, 12, 14, tzinfo=metro.IST)
    with pytest.raises(ValueError, match="Incomplete Bengaluru"):
        metro.parse(archive(), now)
    monkeypatch.setattr(metro, "MIN_STOPS", {"purple": 2, "green": 2})
    with pytest.raises(ValueError, match="Inconsistent"):
        metro.parse(archive(arrival="23:58:00"), now)
    with pytest.raises(ValueError, match="Invalid GTFS time"):
        metro.parse(archive(arrival="23:67:00"), now)
    for args in [{"end": "20261213"}, {"lon": "76"}, {"lon": "77.56"}, {"parent": ""}]:
        with pytest.raises(ValueError):
            metro.parse(archive(**args), now)


def test_reject_unreliable_fares():
    stops = {s: {"zone_id": s, "parent_station": "", "stop_id": s} for s in ("A", "B")}
    price = {"agency_id": "bmrcl", "fare_id": "f", "price": "20", "currency_type": "INR"}
    rules = [{"origin_id": a, "destination_id": b, "fare_id": "f"}
             for a, b in [("A", "B"), ("B", "A")]]
    for invalid in [{"price": "-5"}, {"price": "0"}, {"price": "1.001"}, {"currency_type": "USD"}]:
        with pytest.raises(ValueError, match="Invalid Metro fare"):
            metro.fare_matrix([price | invalid], rules, stops, stops)
    for bad in [rules[:1], rules * 2, [rules[0] | {"fare_id": "unknown"}]]:
        with pytest.raises(ValueError, match="Metro fare"):
            metro.fare_matrix([price], bad, stops, stops)


def test_cache_refresh_keeps_last_good_map(tmp_path, monkeypatch):
    monkeypatch.setenv("URBANTWIN_METRO_DIR", str(tmp_path))
    monkeypatch.setattr(metro, "MIN_STOPS", {"purple": 2, "green": 2})
    monkeypatch.setattr(metro, "_retry_after", 0)
    requests = []
    raw = archive()

    def fetch(req, timeout):
        requests.append(req.full_url)
        return io.BytesIO(raw if len(requests) == 1 else b"invalid")

    monkeypatch.setattr(metro, "urlopen", fetch)
    with TestClient(create_app()) as client:
        def read():
            return client.get("/api/v1/city/metro").json()

        assert read() == {"network": None, "stale": True, "updating": True}
        fresh = read()
        path = "/api/v1/city/metro"
        tag = client.get(path).headers["etag"]
        before = metro._decode.cache_info().hits
        assert client.get(path, headers={"If-None-Match": tag}).status_code == 304
        assert metro._decode.cache_info().hits == before + 1
        data = fresh["network"]
        assert not fresh["stale"] and not fresh["updating"]
        assert data["lines"][0]["stops"] == ["w", "mid"]
        assert data["lines"][0]["indices"] == [0, 2]
        assert data["lines"][0]["forward"]["arrival"] == [0, 180]
        assert data["lines"][0]["forward"]["interval"] == 600
        assert data["lines"][0]["reverse"]["arrival"] == [0, 240]
        assert data["lines"][1]["forward"]["interval"] == 480
        assert data["lines"][1]["reverse"] is None
        assert data["transfers"] == [{"station": "mid", "from": "purple", "to": "green", "seconds": 180}]
        assert len(data["stations"]) == 3
        assert data["fare_paise"] == [
            [None, 1000, 1550], [1000, None, 1000], [1550, 1000, None]
        ]
        assert data["stations"][1]["lines"] == ["purple", "green"]
        assert (tmp_path / (data["sha256"] + ".zip")).read_bytes() == raw
        assert requests == [metro.URL]
        old = {k: v for k, v in data.items() if k != "fare_paise"}
        (tmp_path / "network.json").write_text(json.dumps(old))
        upgrading = client.get(path, headers={"If-None-Match": tag})
        assert upgrading.json()["updating"] and upgrading.headers["cache-control"] == "no-store"
        assert read()["network"] == data
        assert requests == [metro.URL]
        data["checked_at"] = (datetime.now(metro.IST) - timedelta(days=2)).isoformat()
        (tmp_path / "network.json").write_text(json.dumps(data))
        assert read()["updating"]
        assert read() == {"network": data, "stale": True, "updating": False}
        assert len(requests) == 2
