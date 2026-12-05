#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv reader_password DB_READER_PASSWORD
CREATE ROLE urbantwin_reader LOGIN PASSWORD :'reader_password';
SQL
