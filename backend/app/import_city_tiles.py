"""Download the bounded city once. Resume interrupted downloads and publish only complete archives."""

import gzip
import hashlib
import json
import math
import os
import re
import sqlite3
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from urllib.request import Request, urlopen

from app.city_tiles import BOUNDS, CREDIT, DISCOVERY, MAX_ZOOM, MIN_ZOOM, archive_dir


def coordinates():
    west, south, east, north = BOUNDS
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        size = 2**z

        def tile_y(lat):
            return int(
                (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size
            )

        for x in range(
            int((west + 180) / 360 * size), int((east + 180) / 360 * size) + 1
        ):
            for y in range(tile_y(north), tile_y(south) + 1):
                yield z, x, y


def fetch(url):
    request = Request(
        url,
        headers={
            "User-Agent": "UrbanTwinAI/0.6 (https://github.com/Suri1107/UrbanTwin-AI)"
        },
    )
    for attempt in range(4):
        try:
            with urlopen(request, timeout=35) as response:
                data = response.read(16_000_001)
                if len(data) > 16_000_000:
                    raise ValueError("Oversized tile response")
                return gzip.decompress(data) if data.startswith(b"\x1f\x8b") else data
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def run():
    root = archive_dir()
    root.mkdir(parents=True, exist_ok=True)
    # An OS-backed SQLite lock is released even if an importer stops midsession.
    with closing(sqlite3.connect(root / "import-lock.sqlite3", timeout=2)) as lock:
        lock.execute("BEGIN IMMEDIATE")
        import_edition(root)


def import_edition(root):
    template = json.loads(fetch(DISCOVERY))["tiles"][0]
    match = re.fullmatch(
        r"https://tiles\.openfreemap\.org/planet/(\d{8}_\d{6}_[a-z0-9]+)/\{z\}/\{x\}/\{y\}\.pbf",
        template,
    )
    if not match:
        raise ValueError("Expected a versioned OpenFreeMap tile source")
    revision = match[1]
    path = root / (revision + ".mbtiles")
    coords = list(coordinates())

    def download(coord):
        z, x, y = coord
        raw = fetch(template.format(z=z, x=x, y=y))
        if raw[:1] != b"\x1a":
            raise ValueError(f"Invalid vector tile at {coord}")
        return z, x, 2**z - 1 - y, gzip.compress(raw, compresslevel=3, mtime=0)

    # Completed editions are immutable. The staging database also permits a retry to resume.
    if not path.exists():
        staging = root / (revision + ".partial")
        with closing(sqlite3.connect(staging, timeout=60)) as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS tiles (zoom_level INTEGER,tile_column INTEGER,tile_row INTEGER,tile_data BLOB NOT NULL, PRIMARY KEY(zoom_level,tile_column,tile_row)) WITHOUT ROWID"
            )
            db.execute(
                "CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value TEXT)"
            )
            stored = {
                (z, x, 2**z - 1 - y)
                for z, x, y in db.execute(
                    "SELECT zoom_level,tile_column,tile_row FROM tiles"
                )
            }
            todo = [c for c in coords if c not in stored]
            with ThreadPoolExecutor(max_workers=4) as pool:
                for i, row in enumerate(pool.map(download, todo), 1):
                    db.execute("INSERT OR IGNORE INTO tiles VALUES (?,?,?,?)", row)
                    if i % 25 == 0:
                        db.commit()
                        print(f"{i + len(stored)}/{len(coords)} tiles", flush=True)
            if db.execute("SELECT count(*) FROM tiles").fetchone()[0] != len(coords):
                raise ValueError("Incomplete city archive")
            metadata = {
                "name": "Bengaluru",
                "format": "pbf",
                "version": "1",
                "type": "baselayer",
                "bounds": ",".join(map(str, BOUNDS)),
                "minzoom": str(MIN_ZOOM),
                "maxzoom": str(MAX_ZOOM),
                "attribution": CREDIT,
                "source": template,
            }
            db.executemany(
                "INSERT OR REPLACE INTO metadata VALUES (?,?)", metadata.items()
            )
            db.commit()
        staging.replace(path)
    with path.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    info = {
        "mode": "local",
        "revision": revision,
        "tiles": [f"/api/v1/city/tiles/{revision}/{{z}}/{{x}}/{{y}}.pbf"],
        "minzoom": MIN_ZOOM,
        "maxzoom": MAX_ZOOM,
        "bounds": BOUNDS,
        "source": template,
        "attribution": CREDIT,
        "tile_count": len(coords),
        "sha256": digest,
    }
    with tempfile.NamedTemporaryFile(
        mode="w", dir=root, delete=False, encoding="utf-8"
    ) as out:
        json.dump(info, out)
    os.replace(out.name, root / "active.json")
    print(json.dumps(info))


if __name__ == "__main__":
    run()
