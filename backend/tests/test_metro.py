import io
import json
from datetime import datetime, timedelta
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from app import metro
from app.main import create_app


def archive(*, end="20991231", lon="77.55", parent="mid"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as z:
        z.writestr("feed_info.txt", "feed_version,feed_start_date,feed_end_date\n"
                   f"example,20200101,{end}\n")
        z.writestr("routes.txt", "route_id,agency_id,route_type,route_color,route_long_name\n"
                   "purple,bmrcl,1,991199,Purple Line\ngreen,bmrcl,1,008833,Green Line\n")
        z.writestr("calendar.txt", "service_id,start_date,end_date\na,20200101,20991231\n")
        z.writestr("trips.txt", "trip_id,route_id,service_id,direction_id,shape_id\n"
                   "p,purple,a,0,one\ng,green,a,0,two\n")
        z.writestr("stops.txt", "stop_id,stop_name,stop_lon,stop_lat,parent_station\n"
                   "w,West,77.5,13,\nmid,Central,77.55,13,\np1,Platform,77.55,13,mid\n"
                   f"p2,Platform,77.55,13,{parent}\ns,South,77.55,12.95,\n")
        z.writestr("stop_times.txt", "trip_id,stop_id,stop_sequence\n"
                   "p,p1,2\np,w,1\ng,p2,1\ng,s,2\n")
        z.writestr("shapes.txt", "shape_id,shape_pt_lon,shape_pt_lat,shape_pt_sequence\n"
                   "one,77.5,13,1\none,77.53,12.999,2\none,77.55,13,3\n"
                   f"two,{lon},13,1\ntwo,77.55,12.95,2\n")
    return stream.getvalue()


def test_validates_geometry_interchanges_coverage_and_expiry(monkeypatch):
    now = datetime(2026, 12, 14, tzinfo=metro.IST)
    with pytest.raises(ValueError, match="Incomplete Bengaluru"):
        metro.parse(archive(), now)
    monkeypatch.setattr(metro, "MIN_STOPS", {"purple": 2, "green": 2})
    for args in [{"end": "20261213"}, {"lon": "76"}, {"lon": "77.56"}, {"parent": ""}]:
        with pytest.raises(ValueError):
            metro.parse(archive(**args), now)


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
        data = fresh["network"]
        assert not fresh["stale"] and not fresh["updating"]
        assert data["lines"][0]["stops"] == ["w", "mid"]
        assert data["lines"][0]["indices"] == [0, 2]
        assert len(data["stations"]) == 3
        assert data["stations"][1]["lines"] == ["purple", "green"]
        assert (tmp_path / (data["sha256"] + ".zip")).read_bytes() == raw
        assert requests == [metro.URL]
        data["checked_at"] = (datetime.now(metro.IST) - timedelta(days=2)).isoformat()
        (tmp_path / "network.json").write_text(json.dumps(data))
        assert read()["updating"]
        assert read() == {"network": data, "stale": True, "updating": False}
        assert len(requests) == 2
