"""Read model snapshots and their original downloads without contacting providers."""

import gzip
import json
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response

from app.environment_ingest import FIELDS, SITES
from app.public_data import accepts_gzip


def routes(query):
    router = APIRouter(prefix="/api/v1/environment", tags=["environment"])

    @router.get("")
    def environment(request: Request, as_of: datetime | None = None):
        if as_of is not None and as_of.tzinfo is None:
            raise HTTPException(422, "Include a time zone in the edition timestamp.")
        feeds = query(
            """SELECT DISTINCT ON(d.feed) d.feed,d.id,d.source_id,d.fetched_at,d.url,d.sha256,d.locations,
            r.attempted_at,r.ok FROM environment.downloads d LEFT JOIN environment.refresh r USING(feed)
            WHERE CAST(:at AS timestamptz) IS NULL OR d.fetched_at<=:at
            ORDER BY d.feed,d.fetched_at DESC,d.id DESC""",
            {"at": as_of},
        )
        editions = query("""SELECT DISTINCT date_trunc('hour',fetched_at,'UTC') + interval '1 hour' - interval '1 microsecond' AS cutoff
             FROM environment.downloads ORDER BY cutoff DESC LIMIT 72""")
        payload = {
            "now": datetime.now(UTC),
            "sites": SITES,
            "fields": {
                key: {"name": v[0], "unit": v[1], "feed": f}
                for f, fields in FIELDS.items()
                for key, v in fields.items()
            },
            "feeds": {r["feed"]: r for r in feeds},
            "editions": [r["cutoff"].astimezone(UTC) for r in editions],
        }
        # The clock and refresh state must be evaluated on every request.
        body = json.dumps(payload, default=datetime.isoformat, ensure_ascii=False,
                          allow_nan=False, separators=(",", ":")).encode()
        headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
        if accepts_gzip(request):
            headers["Content-Encoding"] = "gzip"
            body = gzip.compress(body, compresslevel=3, mtime=0)
        return Response(body, media_type="application/json", headers=headers)

    @router.get("/downloads/{download_id}")
    def original(download_id: int):
        rows = query(
            "SELECT body,sha256 FROM environment.downloads WHERE id=:id",
            {"id": download_id},
        )
        if not rows:
            raise HTTPException(404, "Unknown environment download.")
        return Response(
            bytes(rows[0]["body"]),
            media_type="application/json",
            headers={"ETag": '"' + rows[0]["sha256"] + '"'},
        )

    return router
