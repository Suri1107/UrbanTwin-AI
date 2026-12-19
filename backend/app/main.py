"""UrbanTwin workspace API."""
import json
import logging
import os
from collections import deque
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from time import perf_counter
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from pydantic import BaseModel, HttpUrl, TypeAdapter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.accounts import routes as account_routes
from app import city_sync
from app.city_map import routes as city_routes
from app.city_tiles import router as tile_routes
from app.metro import router as metro_routes
from app.environment_api import routes as environment_routes
from app.station_weather import router as station_routes
from app.forecast_api import routes as forecast_routes
from app.sensor_api import routes as sensor_routes
from app.traffic import routes as traffic_routes
from app.database import database_engine
from app.pipeline.api import routes as pipeline_routes

VERSION = "1.0.0"
logger = logging.getLogger("uvicorn.error")


class Category(StrEnum):
    geography = "geography"
    weather = "weather"
    environment = "environment"
    traffic = "traffic"


class Source(BaseModel):
    id: str
    name: str
    provider: str
    category: Category
    provenance: str
    license: str
    source_url: HttpUrl
    coverage: str
    planned_frequency: str
    description: str
    ingestion_status: Literal["planned", "ingested", "generated"]
    last_ingested_at: datetime | None


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    environment: str
    checked_at: datetime
    spatial_database_configured: bool


class ZoneNetwork(BaseModel):
    id: str
    name: str
    dataset_id: str
    provenance: str
    road_count: int
    road_length_m: float


def create_app() -> FastAPI:
    sources = TypeAdapter(list[Source]).validate_json(
        Path(__file__).with_name("catalog.json").read_bytes()
    )
    if len({source.id for source in sources}) != len(sources):
        raise ValueError("Source IDs must be unique")
    environment = os.getenv("URBANTWIN_ENV", "development")
    engine = database_engine()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        from app.hub import start_reports
        stop_reports = start_reports(engine)
        stop_sync = city_sync.start()
        try:
            yield
        finally:
            stop_reports.set()
            stop_sync.set()
            if engine is not None:
                engine.dispose()

    app = FastAPI(title="UrbanTwin AI", version=VERSION, lifespan=lifespan, docs_url="/api/docs",
                  redoc_url=None, openapi_url="/api/openapi.json")

    app.state.samples = deque(maxlen=500)
    private_prefixes = (
        "/api/v1/admin/", "/api/v1/activity",
        "/api/v1/auth/", "/api/v1/users/", "/api/v1/analytics/", "/api/v1/simulations",
        "/api/v1/copilot", "/api/v1/reports", "/api/v1/pipelines/monitor",
        "/api/v1/pipelines/refresh", "/api/v1/traffic/route",
        "/api/v1/environment/current",
        "/api/v1/environment/vulnerability",
    )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        if request.url.path.startswith(private_prefixes):
            return JSONResponse({"detail": "Check the fields and try again."}, status_code=422)
        return await request_validation_exception_handler(request, error)

    @app.middleware("http")
    async def log_request(request: Request, call_next):
        start = perf_counter()
        def record(status):
            # Store only route templates, never query strings, account IDs or coordinates.
            path = getattr(request.scope.get("route"), "path", "Unmatched")
            app.state.samples.append((status, round((perf_counter()-start)*1000, 1),
                                      path, datetime.now(UTC)))
        try:
            response = await call_next(request)
        except Exception:
            record(500)
            raise
        record(response.status_code)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith(private_prefixes):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
        logger.info(json.dumps({
            "event": "http_request", "method": request.method,
            "path": request.url.path, "status": response.status_code,
            "elapsed_ms": round((perf_counter() - start) * 1000, 2),
        }))
        return response

    @app.get("/api/v1/health", tags=["system"])
    def health() -> Health:
        """Process liveness. External providers are checked by ingestion jobs."""
        return Health(status="ok", version=VERSION, environment=environment,
                      spatial_database_configured=engine is not None,
                      checked_at=datetime.now(UTC))

    def query(sql: str, params: dict | None = None) -> list[dict]:
        if engine is None:
            raise HTTPException(503, "Spatial database is not configured.")
        try:
            with engine.connect() as connection:
                rows = connection.execute(text(sql), params or {}).mappings()
                return [dict(row) for row in rows]
        except SQLAlchemyError:
            logger.warning("Database read failed")
            raise HTTPException(503, "Spatial database is unavailable.") from None

    @app.get("/api/v1/ready", tags=["system"])
    def readiness():
        """Check the API role can use PostGIS and read the city catalog."""
        try:
            query("SELECT postgis_version(), EXISTS (SELECT 1 FROM urban.data_sources)")
        except HTTPException as error:
            if error.status_code != 503:
                raise
            return JSONResponse({"status": "unavailable"}, status_code=503,
                                headers={"Cache-Control": "no-store"})
        return JSONResponse({"status": "ready"}, headers={"Cache-Control": "no-store"})

    @app.get("/api/v1/sources", tags=["catalog"])
    def list_sources(category: Category | None = None) -> list[Source]:
        """Return registered source metadata; ingestion timestamps start empty."""
        if engine is None:
            return [source for source in sources if category is None or source.category == category]
        sql = "SELECT * FROM urban.data_sources"
        if category is not None:
            sql += " WHERE category = :category"
        sql += " ORDER BY array_position(CAST(:registry_ids AS text[]), id), id"
        params = {"category": category, "registry_ids": [source.id for source in sources]}
        return [Source.model_validate(row) for row in query(sql, params)]

    @app.get("/api/v1/zones", tags=["spatial"])
    def zones() -> list[ZoneNetwork]:
        """Road segment count and clipped road length per versioned study cell."""
        return [ZoneNetwork.model_validate(row) for row in query(
            "SELECT * FROM urban.zone_network ORDER BY dataset_id, id"
        )]

    app.include_router(city_routes(query))
    app.include_router(tile_routes)
    app.include_router(metro_routes)
    app.include_router(environment_routes(query))
    app.include_router(station_routes)
    app.include_router(forecast_routes(query))
    app.include_router(sensor_routes(query))
    app.include_router(traffic_routes(query))
    app.include_router(account_routes(engine, environment, query))
    app.include_router(pipeline_routes(query))
    return app


app = create_app()
