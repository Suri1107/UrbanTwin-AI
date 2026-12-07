"""Load a bounded Bengaluru OSM extract. Run as an operator, outside API requests."""

import argparse
import hashlib
import json
import math
import re
from pathlib import Path
from urllib.request import Request, urlopen

from sqlalchemy import text

from app.database import database_engine

URL = "https://api.openstreetmap.org/api/0.6/map.json?bbox=77.58,12.97,77.60,12.98"
BOUNDS = {"minlon": 77.58, "minlat": 12.97, "maxlon": 77.60, "maxlat": 12.98}


def height(tags):
    value = re.fullmatch(
        r"(\d+(?:\.\d+)?)\s*(m|ft)?", str(tags.get("height", "")).strip()
    )
    if value:
        metres = float(value[1]) * (0.3048 if value[2] == "ft" else 1)
        if 0 < metres <= 1000:
            return metres, "OSM height tag"
    levels = str(tags.get("building:levels", ""))
    if re.fullmatch(r"\d+(?:\.\d+)?", levels) and 0 < float(levels) <= 200:
        return float(levels) * 3, "Estimated at 3 m per tagged level"
    return None, "Height unknown"


def features(document):
    if document.get("bounds") != BOUNDS:
        raise ValueError(
            "Expected the Bengaluru study bounds from the documented map URL."
        )
    elements = document["elements"]
    nodes = {n["id"]: (n["lon"], n["lat"]) for n in elements if n["type"] == "node"}
    for way in elements:
        tags = way.get("tags", {})
        if way["type"] != "way":
            continue
        road = bool(tags.get("highway")) and tags.get("area") != "yes"
        building = (
            tags.get("building") not in (None, "no")
            and way["nodes"][0] == way["nodes"][-1]
        )
        if not (road or building):
            continue
        points = [nodes[n] for n in way["nodes"]]
        if not all(
            math.isfinite(x)
            and math.isfinite(y)
            and -180 <= x <= 180
            and -90 <= y <= 90
            for x, y in points
        ):
            raise ValueError("Invalid geographic coordinate")
        for kind, enabled in (("road", road), ("building", building)):
            if not enabled or len(set(points)) < (2 if kind == "road" else 3):
                continue
            metres, basis = height(tags) if kind == "building" else (None, None)
            geometry = (
                {"type": "LineString", "coordinates": points}
                if kind == "road"
                else {"type": "Polygon", "coordinates": [points]}
            )
            yield {
                "osm_id": way["id"],
                "kind": kind,
                "class": tags["highway" if kind == "road" else "building"],
                "name": tags.get("name:en") or tags.get("name") or "",
                "version": way["version"],
                "edited_at": way["timestamp"],
                "height_m": metres,
                "height_basis": basis,
                "geometry": json.dumps(geometry),
            }


def load(engine, body):
    checksum = hashlib.sha256(body).hexdigest()
    rows = list(features(json.loads(body)))
    if not rows:
        raise ValueError("Empty input. The current extract has been preserved.")
    with engine.begin() as db:
        db.execute(text("SELECT pg_advisory_xact_lock(814132,6)"))
        if db.scalar(text("SELECT sha256 FROM citymap.features LIMIT 1")) == checksum:
            return dict(
                db.execute(
                    text("SELECT kind,count(*) FROM citymap.features GROUP BY kind")
                ).all()
            ), checksum
        db.execute(
            text("""INSERT INTO citymap.extract(sha256,body,source_url) VALUES(:sha,:body,:url)
                         ON CONFLICT DO NOTHING"""),
            {"sha": checksum, "body": body, "url": URL},
        )
        db.execute(
            text(
                "CREATE TEMP TABLE incoming_map (LIKE citymap.features INCLUDING DEFAULTS) ON COMMIT DROP"
            )
        )
        db.execute(
            text("""INSERT INTO incoming_map(osm_id,kind,name,class,version,edited_at,height_m,height_basis,sha256,geom)
                 VALUES(:osm_id,:kind,:name,:class,:version,:edited_at,:height_m,:height_basis,:sha,ST_GeomFromGeoJSON(:geometry))"""),
            [{**row, "sha": checksum} for row in rows],
        )
        db.execute(text("DELETE FROM citymap.features"))
        db.execute(
            text("""
          INSERT INTO citymap.features
          SELECT osm_id,kind,name,class,version,edited_at,height_m,height_basis,sha256,clipped
          FROM incoming_map CROSS JOIN LATERAL (
             SELECT ST_CollectionExtract(ST_Intersection(ST_MakeValid(geom),
                     ST_MakeEnvelope(77.58,12.97,77.60,12.98,4326)),CASE WHEN kind='road' THEN 2 ELSE 3 END) AS clipped
          ) c WHERE NOT ST_IsEmpty(clipped)
        """)
        )
        counts = dict(
            db.execute(
                text("SELECT kind,count(*) FROM citymap.features GROUP BY kind")
            ).all()
        )
        if not counts.get("road") or not counts.get("building"):
            raise ValueError(
                "Expected both mapped roads and buildings in the study area."
            )
        db.execute(
            text("""UPDATE urban.data_sources SET ingestion_status='ingested',last_ingested_at=now()
                         WHERE id='osm-roads'""")
        )
    return counts, checksum


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--file",
        type=Path,
        help="Replay an original map.json for the documented bounds",
    )
    group.add_argument(
        "--fetch", action="store_true", help="Download the current bounded OSM extract"
    )
    args = parser.parse_args()
    engine = database_engine()
    if engine is None:
        parser.error("An operator database connection is required.")
    if args.file:
        body = args.file.read_bytes()
    else:
        with urlopen(
            Request(
                URL,
                headers={
                    "User-Agent": "UrbanTwinAI/0.6 (https://github.com/Suri1107/UrbanTwin-AI)"
                },
            ),
            timeout=60,
        ) as response:
            body = response.read(32_000_001)
    if len(body) > 32_000_000:
        parser.error("Extract exceeds the 32 MB import limit.")
    print(load(engine, body))
