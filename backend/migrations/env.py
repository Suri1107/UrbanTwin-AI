from alembic import context
from sqlalchemy import text

from app.database import database_engine

engine = database_engine()
if engine is None:
    raise RuntimeError("Configure DATABASE_URL or the UrbanTwin PostgreSQL settings first.")

with engine.begin() as connection:
    # Serialize migrations, including creation of the revision table.
    connection.execute(text("SELECT pg_advisory_xact_lock(814132, 1)"))
    context.configure(connection=connection, version_table_schema="public")
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()
