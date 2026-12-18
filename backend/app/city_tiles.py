"""Serve a versioned Bengaluru vector tile archive, or discover the public source."""

import json
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, Response

from app.public_data import file_bytes, public_json

BOUNDS = (77.34, 12.73, 77.90, 13.24)
MIN_ZOOM, MAX_ZOOM = 7, 14
DISCOVERY = "https://tiles.openfreemap.org/planet/latest"
CREDIT = "OpenFreeMap · OpenMapTiles · © OpenStreetMap contributors"
router = APIRouter(prefix="/api/v1/city/tiles", tags=["spatial"])


def archive_dir():
    return Path(
        os.environ.get(
            "URBANTWIN_CITY_MAP_DIR",
            Path(__file__).resolve().parents[2] / "data" / "city-map",
        )
    )


@router.get("/source")
def source():
    try:
        return json.loads((archive_dir() / "active.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"mode": "online", "url": DISCOVERY, "bounds": BOUNDS}


@router.get("/places")
def places(request: Request):
    edition = source().get("revision", "")
    if not re.fullmatch(r"[0-9]{8}_[0-9]{6}_[a-z0-9]+", edition):
        return []
    path = archive_dir() / (edition + ".places.json")
    return public_json(request, file_bytes(path)) if path.is_file() else []


@router.get("/venues")
def venues(request: Request):
    edition = source().get("revision", "")
    if re.fullmatch(r"[0-9]{8}_[0-9]{6}_[a-z0-9]+", edition):
        path = archive_dir() / (edition + ".venues.json")
        if path.is_file():
            return public_json(request, file_bytes(path))
    raise HTTPException(404, "Station guide unavailable for this map edition")


@router.get("/{revision}/{z}/{x}/{y}.pbf")
def tile(revision: str, z: int, x: int, y: int):
    if (
        not re.fullmatch(r"[0-9]{8}_[0-9]{6}_[a-z0-9]+", revision)
        or not MIN_ZOOM <= z <= MAX_ZOOM
        or not (0 <= x < 2**z and 0 <= y < 2**z)
    ):
        raise HTTPException(404, "Unknown map tile")
    path = archive_dir() / (revision + ".mbtiles")
    if not path.is_file():
        raise HTTPException(404, "Unknown map edition")
    with closing(
        sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    ) as db:
        row = db.execute(
            "SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?",
            (z, x, 2**z - 1 - y),
        ).fetchone()
    if row is None:
        return Response(status_code=204)
    return Response(
        row[0],
        media_type="application/vnd.mapbox-vector-tile",
        headers={
            "Content-Encoding": "gzip",
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )
