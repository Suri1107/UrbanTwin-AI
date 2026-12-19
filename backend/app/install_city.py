"""Install the public city edition in the container at build time."""
import hashlib
import json
import shutil
import sqlite3
import tempfile
import time
import zipfile
from contextlib import closing
from pathlib import Path
from urllib.request import urlopen

URL = ("https://github.com/Suri1107/UrbanTwin-AI/releases/download/"
       "bengaluru-data-20261122-v1/bengaluru-20261122.zip")
DIGEST = "9d7f9ac1f5644c57e5d6453585be141d131eef5cc0739a35819993dbd1c8a852"


def validate(root):
    def read(name):
        return json.loads((root / name).read_bytes())

    edition = read("active.json")
    revision = edition["revision"]
    metro = read("metro/network.json")
    flood = read("flood-sites.json")
    for path, key in (
        (revision + ".mbtiles", edition["sha256"]),
        ("metro/" + metro["sha256"] + ".zip", metro["sha256"]),
        ("vulnerability-" + flood["sha256"] + ".json", flood["sha256"]),
    ):
        with (root / path).open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != key:
                raise ValueError(f"Source mismatch for {path}")
    with closing(sqlite3.connect((root / (revision + ".mbtiles")).as_uri() + "?mode=ro", uri=True)) as db:
        tiles = db.execute("SELECT count(*) FROM tiles").fetchone()[0]
    sizes = (tiles, len(read(revision + ".places.json")),
             len(read(revision + ".venues.json")["entries"]), len(metro["stations"]))
    if sizes != (949, 1974, 5623, 88) or not all(
        [metro["fare_paise"], metro["transfers"], flood["sites"],
         *(root.joinpath(revision + ext).stat().st_size for ext in (".roads", ".walk"))]
    ):
        raise ValueError("Incomplete city edition")
    print("Verified tiles, localities, venues and metro stations", sizes)


def install(archive, target):
    target = target.resolve()
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
            raise ValueError("Untrusted city release")
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        stage = Path(tmp) / "city"
        with zipfile.ZipFile(archive) as bundle:
            bundle.extractall(stage)
        validate(stage)
        stage.rename(target)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / "city.zip"
        for attempt in range(3):
            try:
                with urlopen(URL, timeout=90) as response, archive.open("wb") as out:
                    shutil.copyfileobj(response, out)
                install(archive, Path("/srv/city-map"))
                break
            except (OSError, ValueError):
                if attempt == 2:
                    raise
                time.sleep(3)
