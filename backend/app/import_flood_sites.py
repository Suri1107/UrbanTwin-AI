"""Install the published Bengaluru flood vulnerability points beside the street index."""

import hashlib
import json
from datetime import UTC, datetime
from urllib.request import urlopen

from app.city_tiles import BOUNDS, archive_dir

URL = "https://services1.arcgis.com/7DRakJXKPEhwv0fM/arcgis/rest/services/Bengaluru_Flood_Vulnerable_Zones_WFL1/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,Vulnerable_Locations,Latitude,Longitude,Vulnerable_Buffer_radius,Vulnerability_Type,Zone&returnGeometry=false&orderByFields=OBJECTID&f=json"
ITEM = "https://www.arcgis.com/home/item.html?id=fe3318bb1afe4a75a14bc10e9982644c"


def normalize(data):
    records = json.loads(data)
    if records.get("exceededTransferLimit"):
        raise ValueError("Incomplete flood layer")
    sites = {}
    west, south, east, north = BOUNDS
    for feature in records["features"]:
        row = feature["attributes"]
        name = (row.get("Vulnerable_Locations") or "").strip()
        x, y = row.get("Longitude"), row.get("Latitude")
        radius = row.get("Vulnerable_Buffer_radius")
        severity = row.get("Vulnerability_Type")
        if (
            not name
            or severity not in {"Moderate", "Severe"}
            or not all(type(v) in (int, float) for v in (x, y, radius))
        ):
            continue
        if not (west <= x <= east and south <= y <= north and 0 < radius <= 1000):
            continue
        if (x, y) in sites:
            prior = sites[x, y]
            radius = max(radius, prior["radius"])
            if prior["severity"] == "Severe":
                severity = "Severe"
                name = prior["name"]
        sites[x, y] = {
            "name": name,
            "point": [x, y],
            "radius": radius,
            "severity": severity,
        }
    return list(sites.values())


def run():
    with urlopen(URL, timeout=25) as response:
        data = response.read(2000000)
    sites = normalize(data)
    if not sites:
        raise ValueError("No usable sites")
    root = archive_dir()
    root.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(data).hexdigest()
    (root / f"vulnerability-{digest}.json").write_bytes(data)
    info = {
        "source": ITEM,
        "url": URL,
        "sha256": digest,
        "retrieved_at": datetime.now(UTC).isoformat(),
        "credit": "Bengaluru Flood Vulnerable Zones · vrb627_ut_austin · ArcGIS",
        "sites": sites,
    }
    tmp = root / "flood-sites.json.tmp"
    tmp.write_text(json.dumps(info), encoding="utf-8")
    tmp.replace(root / "flood-sites.json")
    print(
        f"Installed {len(sites)} unique Bengaluru vulnerability points, SHA256 {digest}"
    )


if __name__ == "__main__":
    run()
