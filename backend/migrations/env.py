from alembic import context
from sqlalchemy import text

from app.database import database_engine


def migrate(connection):
    # Serialize migrations, including creation of the revision table.
    connection.execute(text("SELECT pg_advisory_xact_lock(814132, 1)"))
    context.configure(connection=connection, version_table_schema="public")
    with context.begin_transaction():
        context.run_migrations()


provided = context.config.attributes.get("connection")
if provided is not None:
    migrate(provided)
else:
    engine = database_engine()
    if engine is None:
        raise RuntimeError("Configure DATABASE_URL or the UrbanTwin PostgreSQL settings first.")
    try:
        with engine.begin() as connection:
            migrate(connection)
    finally:
        engine.dispose()
