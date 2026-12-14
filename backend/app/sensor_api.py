"""Read the saved virtual network and resume its committed event stream."""

import asyncio
import json

from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

FRAME = "SELECT tick,simulated_at,emitted_at,generator,devices FROM iot.frames"


def routes(query):
    router = APIRouter(prefix="/api/v1/sensors", tags=["virtual sensors"])

    @router.get("")
    def snapshot(tick: int | None = Query(None, ge=0, le=9223372036854775807)):
        rows = query(FRAME + " ORDER BY tick DESC LIMIT 1") if tick is None else query(
            FRAME + " WHERE tick=:tick", {"tick": tick}
        )
        if not rows:
            raise HTTPException(404, "The requested virtual sensor frame is unavailable.")
        return rows[0]

    @router.get("/events")
    async def events(
        request: Request,
        after: int = Query(-1, ge=-1),
        last_event_id: int | None = Header(default=None, ge=0),
    ):
        cursor = after if last_event_id is None else last_event_id
        sql = FRAME + " WHERE tick>:cursor ORDER BY tick LIMIT 24"
        first = await run_in_threadpool(query, sql, {"cursor": cursor})

        async def stream():
            nonlocal cursor
            rows = first
            while not await request.is_disconnected():
                for row in rows:
                    cursor = row["tick"]
                    yield f"id: {cursor}\nevent: frame\ndata: {json.dumps(jsonable_encoder(row), allow_nan=False)}\n\n"
                if len(rows) < 24:
                    yield ": waiting for committed ticks\n\n"
                    await asyncio.sleep(2)
                rows = await run_in_threadpool(query, sql, {"cursor": cursor})

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.get("/{sensor_id}/history")
    def history(
        sensor_id: str,
        through: int | None = Query(None, ge=0),
        minutes: int = Query(24, ge=1, le=120),
    ):
        # Keep silent clock ticks so an offline gap cannot be plotted as a zero.
        rows = query(
            """WITH recent AS (
            SELECT tick, simulated_at,devices FROM iot.frames
            WHERE CAST(:end AS bigint) IS NULL OR tick<=:end ORDER BY tick DESC LIMIT :count)
            SELECT tick,simulated_at,d->'reading' AS reading,d->>'status' AS status
            FROM recent CROSS JOIN LATERAL jsonb_array_elements(devices) d
            WHERE d->>'id'=:id ORDER BY tick""",
            {"id": sensor_id, "end": through, "count": minutes},
        )
        if not rows:
            raise HTTPException(404, "No saved history for this sensor and time.")
        alerts = query(
            """SELECT reason,raised_at,CASE WHEN resolved_at<=:end THEN resolved_at END AS resolved_at
            FROM urban.sensor_alerts WHERE sensor_id=:id AND raised_at<=:end
            AND (resolved_at IS NULL OR resolved_at>=:start) ORDER BY raised_at DESC""",
            {
                "id": sensor_id,
                "start": rows[0]["simulated_at"],
                "end": rows[-1]["simulated_at"],
            },
        )
        return {"sensor_id": sensor_id, "history": rows, "alerts": alerts}

    return router
