"""Isolated PostGIS database for tests that commit transactions."""

from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine

from app.database import database_engine
from app.seed import seed


@contextmanager
def isolated_database(monkeypatch):
    """Exercise real independent commits and locks without touching an operator's observations."""
    parent = database_engine()
    assert parent is not None
    dbname = "urbantwin_test_" + uuid4().hex
    admin = parent.execution_options(isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE {dbname} TEMPLATE template0")
    url = parent.url.set(database=dbname)
    engine = create_engine(url)
    try:
        monkeypatch.setenv("DATABASE_URL", url.render_as_string(hide_password=False))
        command.upgrade(
            Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head"
        )
        with engine.begin() as db:
            seed(db)
        yield engine
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.exec_driver_sql(f"DROP DATABASE {dbname}")
        parent.dispose()
