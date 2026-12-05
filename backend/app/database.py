"""PostgreSQL configuration shared by the API, migrations and seed command."""
import os

from sqlalchemy import URL, create_engine
from sqlalchemy.engine import Engine


def database_engine() -> Engine | None:
    url = os.getenv("DATABASE_URL")
    if not url and os.getenv("PGHOST"):
        url = URL.create(
            "postgresql+psycopg", username=os.environ["PGUSER"],
            password=os.environ.get("PGPASSWORD"), host=os.environ["PGHOST"],
            port=int(os.getenv("PGPORT", "5432")), database=os.environ["PGDATABASE"],
        )
    if not url:
        return None
    return create_engine(url, pool_pre_ping=True, pool_size=4, max_overflow=2,
                         pool_timeout=5, connect_args={"connect_timeout": 3}, hide_parameters=True)
