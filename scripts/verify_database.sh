#!/usr/bin/env bash
# CI acceptance against its isolated Compose project. Restarts only that project's db service.
set -euo pipefail
db() { docker compose exec -T db "$@"; }
fingerprint() {
  db psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$1" < scripts/database_fingerprint.sql
}
# Hold the source snapshot steady during the isolated backup comparison.
docker compose stop environment-refresh virtual-sensors
original=$(fingerprint urbantwin)
docker compose run --rm migrate
test "$original" = "$(fingerprint urbantwin)"
docker compose restart db
for attempt in {1..30}; do
  if db pg_isready -h 127.0.0.1 -U postgres -d urbantwin >/dev/null; then break; fi
  sleep 1
done
test "$original" = "$(fingerprint urbantwin)"
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
restored="urbantwin_restore_${GITHUB_RUN_ID:-$(date +%s)}_${GITHUB_RUN_ATTEMPT:-1}"
db pg_dump -Fc --no-owner -U postgres urbantwin > "$archive"
db createdb -T template0 -U postgres "$restored"
db pg_restore --exit-on-error --single-transaction --no-owner -U postgres -d "$restored" < "$archive"
test "$original" = "$(fingerprint "$restored")"
echo "Seed replay, database restart and restored spatial fingerprint match."
