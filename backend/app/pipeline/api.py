"""Read-only traceability endpoints; writes stay in the operator CLI."""

from collections.abc import Callable
from datetime import date, datetime

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel


class DailyMean(BaseModel):
    source_id: str
    zone_id: str
    zone_name: str
    day: date
    metric: str
    unit: str
    provenance: str
    mean_value: float
    total: float
    hours: int


class Contribution(BaseModel):
    observed_at: datetime
    value: float
    run_id: int
    download_id: int
    raw_index: int
    sha256: str
    fetched_at: datetime
    request_url: str


class Run(BaseModel):
    id: int
    source_id: str
    status: str
    mode: str
    started_at: datetime
    finished_at: datetime | None
    duration_seconds: float | None
    records_read: int
    records_written: int
    rejected: int
    duplicates: int
    error_message: str | None
    download_id: int | None
    watermark: datetime | None


class Check(BaseModel):
    rule: str
    failures: int


class Rejection(BaseModel):
    raw_index: int
    reason: str


class Audit(BaseModel):
    run: Run
    checks: list[Check]
    quarantine: list[Rejection]


def routes(query: Callable) -> APIRouter:
    router = APIRouter(prefix="/api/v1/pipelines", tags=["data engineering"])
    run_sql = """SELECT r.*,extract(epoch FROM (finished_at-started_at)) AS duration_seconds
                 FROM urban.pipeline_runs r"""

    @router.get("/summaries")
    def summaries(
        limit: int = Query(28, ge=1, le=100), offset: int = Query(0, ge=0), day: date | None = None
    ) -> list[DailyMean]:
        return query(
            """SELECT * FROM gold.daily_means WHERE (CAST(:day AS date) IS NULL OR day = CAST(:day AS date))
                        ORDER BY day DESC,source_id,zone_id
                        LIMIT :limit OFFSET :offset""",
            {"limit": limit, "offset": offset, "day": day},
        )

    @router.get("/lineage")
    def lineage(day: date, source_id: str, zone_id: str) -> list[Contribution]:
        rows = query(
            """
            SELECT s.observed_at,s.value,s.run_id,s.download_id,s.raw_index,b.sha256,b.fetched_at,b.request_url
            FROM silver.hourly_values s JOIN bronze.downloads b ON b.id=s.download_id
            WHERE s.source_id=:source AND s.zone_id=:zone AND
                  (s.observed_at AT TIME ZONE 'UTC')::date=:day ORDER BY s.observed_at
        """,
            {"source": source_id, "zone": zone_id, "day": day},
        )
        if not rows:
            raise HTTPException(404, "No contributing rows for this summary.")
        return rows

    @router.get("/runs")
    def runs(limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0)) -> list[Run]:
        return query(
            run_sql + " ORDER BY id DESC LIMIT :limit OFFSET :offset",
            {"limit": limit, "offset": offset},
        )

    @router.get("/runs/{run_id}")
    def audit(run_id: int) -> Audit:
        params = {"id": run_id}
        rows = query(run_sql + " WHERE id=:id", params)
        if not rows:
            raise HTTPException(404, "Unknown pipeline run.")
        return Audit(
            run=rows[0],
            checks=query(
                """
            SELECT rule,failures FROM urban.quality_results WHERE run_id=:id ORDER BY rule
        """,
                params,
            ),
            quarantine=query(
                """
            SELECT raw_index,reason FROM bronze.quarantine WHERE run_id=:id ORDER BY raw_index
        """,
                params,
            ),
        )

    @router.get("/downloads/{download_id}", response_class=Response)
    def original(download_id: int):
        rows = query("SELECT body,sha256 FROM bronze.downloads WHERE id=:id", {"id": download_id})
        if not rows:
            raise HTTPException(404, "Unknown Bronze download.")
        return Response(
            bytes(rows[0]["body"]),
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": f'attachment; filename="bronze-{download_id}.json"',
                "X-Content-Type-Options": "nosniff",
                "ETag": f'"{rows[0]["sha256"]}"',
            },
        )

    return router
