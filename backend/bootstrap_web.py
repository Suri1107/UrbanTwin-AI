"""Initialize a fresh Supabase database from source only, in one transaction."""
import os
from pathlib import Path
import re

from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import URL, create_engine, text

from app.seed import seed


def initialize(db, password):
    if db.scalar(text("""
        SELECT to_regnamespace('urban') IS NOT NULL OR
               to_regclass('public.alembic_version') IS NOT NULL OR
               EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader')
    """)):
        raise RuntimeError("Expected an empty project. No changes applied.")
    driver = db.connection.driver_connection
    driver.execute(sql.SQL("CREATE ROLE urbantwin_reader LOGIN PASSWORD {}").format(
        sql.Literal(password)
    ))
    db.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA public")
    db.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public")
    if db.scalar(text("SELECT to_regprocedure('extensions.crypt(text,text)') IS NOT NULL")):
        db.exec_driver_sql("""
            CREATE FUNCTION public.crypt(text,text) RETURNS text LANGUAGE sql
            AS 'SELECT extensions.crypt($1,$2)';
            CREATE FUNCTION public.gen_salt(text,integer) RETURNS text LANGUAGE sql
            AS 'SELECT extensions.gen_salt($1,$2)';
            REVOKE ALL ON FUNCTION public.crypt(text,text),public.gen_salt(text,integer)
            FROM PUBLIC,anon,authenticated;
        """)
    cfg = Config(str(Path(__file__).with_name("alembic.ini")))
    cfg.attributes["connection"] = db
    command.upgrade(cfg, "head")
    db.exec_driver_sql("REVOKE ALL ON public.alembic_version FROM PUBLIC,anon,authenticated")
    seed(db)
    if db.scalar(text("SELECT count(*) FROM urban.users")):
        raise RuntimeError("Unexpected user records. Rolling back.")
    return db.scalar(text("SELECT version_num FROM public.alembic_version"))


def run():
    host = os.environ["WEB_POOLER"]
    ref = os.environ["WEB_PROJECT"]
    if not re.fullmatch(r"aws-\d+-ap-south-1\.pooler\.supabase\.com", host) or not re.fullmatch(
        "[a-z]{20}", ref
    ):
        raise ValueError("Check the Mumbai session pooler and project reference.")
    url = URL.create("postgresql+psycopg", username="postgres." + ref,
                     password=os.environ.pop("WEB_ADMIN"), host=host, port=5432,
                     database="postgres", query={"sslmode": "verify-full", "connect_timeout": "12",
                     "sslrootcert": str(Path(__file__).resolve().with_name("supabase-root.crt"))})
    reader = os.environ.pop("WEB_READER")
    with create_engine(url, hide_parameters=True).begin() as db:
        revision = initialize(db, reader)
    print("Committed", revision, "with zero accounts.")
    api = url.set(username="urbantwin_reader." + ref, password=reader)
    with create_engine(api, hide_parameters=True).connect() as db:
        print("Reader verified. Catalog sources:", db.scalar(text("SELECT count(*) FROM urban.data_sources")))


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:
        cause = getattr(exc, "orig", exc)
        print("Setup stopped.", type(cause).__name__, getattr(cause, "sqlstate", None))
        message = getattr(getattr(cause, "diag", None), "message_primary", None)
        if message and not re.search(r"password|secret|token|[0-9a-f]{32}", message, re.I):
            print(message[:160])
        elif isinstance(cause, RuntimeError):
            print(str(cause)[:100])
        else:
            for reason in ("password authentication failed", "certificate verify failed",
                           "connection timeout", "timeout expired", "tenant or user not found"):
                if reason in str(cause).lower():
                    print(reason)
                    break
        raise SystemExit(1) from None
