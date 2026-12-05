"""Read-only foundation API. Source registration is independent of ingestion."""
import json
import logging
import os
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from time import perf_counter
from typing import Literal

from fastapi import FastAPI, Request
from pydantic import BaseModel, HttpUrl, TypeAdapter

VERSION = "0.1.0"
logger = logging.getLogger("uvicorn.error")


class Category(StrEnum):
    geography = "geography"
    weather = "weather"
    environment = "environment"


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
    ingestion_status: Literal["planned"]
    last_ingested_at: datetime | None


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    environment: str
    checked_at: datetime


def create_app() -> FastAPI:
    sources = TypeAdapter(list[Source]).validate_json(
        Path(__file__).with_name("catalog.json").read_bytes()
    )
    if len({source.id for source in sources}) != len(sources):
        raise ValueError("Source IDs must be unique")
    environment = os.getenv("URBANTWIN_ENV", "development")
    app = FastAPI(title="UrbanTwin AI", version=VERSION, docs_url="/api/docs",
                  redoc_url=None, openapi_url="/api/openapi.json")

    @app.middleware("http")
    async def log_request(request: Request, call_next):
        start = perf_counter()
        response = await call_next(request)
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
                      checked_at=datetime.now(UTC))

    @app.get("/api/v1/sources", tags=["catalog"])
    def list_sources(category: Category | None = None) -> list[Source]:
        """Return registered source metadata; ingestion timestamps start empty."""
        return [source for source in sources if category is None or source.category == category]

    return app


app = create_app()
