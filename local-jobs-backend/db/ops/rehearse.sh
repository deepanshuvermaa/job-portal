#!/usr/bin/env bash
# Rehearses the Supabase -> Railway data move end to end, locally, in Docker.
# It follows MIGRATE_FROM_SUPABASE.md step for step; only the source differs (a
# postgres:15 database built from archive/sql plus sample rows, standing in for
# Supabase). Re-runnable from scratch: both databases are recreated every time.
#
#   bash db/ops/rehearse.sh            (from local-jobs-backend)
#   KEEP=1 bash db/ops/rehearse.sh     keep the containers afterwards
#
# Needs: docker, psql on the PATH, dbmate (DBMATE=... or the devDependency).
set -euo pipefail

cd "$(dirname "$0")/../.."
REPO_ROOT="$(cd .. && pwd)"
ARCHIVE="$REPO_ROOT/archive/sql"
DBMATE="${DBMATE:-npx --no-install dbmate}"
# SRC_IMAGE: the source stand-in. Supabase runs PostgreSQL 15; any 15+ image dumps the same data.
SRC_IMAGE="${SRC_IMAGE:-postgres:15}"
SRC_PORT="${SRC_PORT:-54330}"
DST_PORT="${DST_PORT:-54331}"
SRC_URL="postgres://postgres:postgres@localhost:${SRC_PORT}/legacy_source"
DST_URL="postgres://postgres:postgres@localhost:${DST_PORT}/railway"
# pg_dump/psql 16 run in a container so their version matches the target.
SRC_URL_DOCKER="postgres://postgres:postgres@host.docker.internal:${SRC_PORT}/legacy_source"
DST_URL_DOCKER="postgres://postgres:postgres@host.docker.internal:${DST_PORT}/railway"
WORK="$(mktemp -d)"
export PGOPTIONS="-c client_min_messages=warning"

step() { printf '\n== %s\n' "$*"; }
run_sql() { psql "$1" -X -q -v ON_ERROR_STOP=1 "${@:2}"; }

start_pg() {  # name image port
  if ! docker ps --format '{{.Names}}' | grep -qx "$1"; then
    docker run --rm -d --name "$1" -p "$3:5432" -e POSTGRES_PASSWORD=postgres "$2" >/dev/null
  fi
  for _ in $(seq 60); do pg_isready -q -h localhost -p "$3" -U postgres && return; sleep 1; done
  echo "$1 did not start" >&2; exit 1
}

cleanup() {
  rm -rf "$WORK"
  if [ "${KEEP:-0}" != "1" ]; then
    docker rm -f localjobs-rehearsal-src localjobs-rehearsal-dst >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

step "0. containers: source ${SRC_IMAGE} (stands in for Supabase), target postgres:16 (Railway)"
start_pg localjobs-rehearsal-src "$SRC_IMAGE" "$SRC_PORT"
start_pg localjobs-rehearsal-dst postgres:16 "$DST_PORT"

step "1. legacy-shaped source database"
run_sql "${SRC_URL%/*}/postgres" -c "DROP DATABASE IF EXISTS legacy_source WITH (FORCE)" -c "CREATE DATABASE legacy_source"
run_sql "$SRC_URL" -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"'
run_sql "$SRC_URL" -f "$ARCHIVE/MIGRATION_FIREBASE_AUTH.sql" >/dev/null
run_sql "$SRC_URL" -f "$ARCHIVE/local-jobs-backend/MIGRATION_CONNECTIONS.sql" >/dev/null
# SCHEMA_UPDATES.sql uses the reserved word `references` unquoted and cannot run
# as written; production must have had it fixed by hand. Quote it here.
sed 's/ADD COLUMN IF NOT EXISTS references JSONB/ADD COLUMN IF NOT EXISTS "references" JSONB/' \
  "$ARCHIVE/local-jobs-backend/SCHEMA_UPDATES.sql" | run_sql "$SRC_URL" -f - >/dev/null
run_sql "$SRC_URL" -f "$ARCHIVE/local-jobs-backend/src/migrations/phase1_platform_upgrade.sql" >/dev/null
run_sql "$SRC_URL" -f "$ARCHIVE/URGENT_FIX_JOBS_TABLE.sql" >/dev/null
run_sql "$SRC_URL" -f db/ops/rehearsal/legacy_drift.sql
run_sql "$SRC_URL" -f db/ops/rehearsal/sample_data.sql
echo "source tables: $(psql "$SRC_URL" -X -tAc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")," \
     "full Aadhaar numbers: $(psql "$SRC_URL" -X -tAc "SELECT count(*) FROM worker_profiles WHERE aadhaar_number IS NOT NULL")"

step "2. pg_dump --data-only --schema=public (pg_dump 16)"
docker run --rm postgres:16 pg_dump "$SRC_URL_DOCKER" --data-only --schema=public > "$WORK/data.sql"
echo "dump: $(wc -c < "$WORK/data.sql" | tr -d ' ') bytes, $(grep -c '^COPY ' "$WORK/data.sql") tables"

step "3. empty PostgreSQL 16, baseline only, recorded in schema_migrations"
run_sql "${DST_URL%/*}/postgres" -c "DROP DATABASE IF EXISTS railway WITH (FORCE)" -c "CREATE DATABASE railway"
mkdir -p "$WORK/baseline"
cp db/migrations/20261219000000_baseline.sql "$WORK/baseline/"
$DBMATE --url "${DST_URL}?sslmode=disable" --migrations-dir "$WORK/baseline" --no-dump-schema up
bash db/ops/verify_migration.sh columns "$SRC_URL" "$DST_URL"

step "4. restore the data (triggers and FK checks off for the copy, one transaction)"
docker run --rm -i -e PGOPTIONS="-c session_replication_role=replica" postgres:16 \
  psql "$DST_URL_DOCKER" -X -q -v ON_ERROR_STOP=1 --single-transaction -f - < "$WORK/data.sql" >/dev/null
run_sql "$DST_URL" -c "ANALYZE"
echo "restored"

step "5a. dbmate up: must stop at the Aadhaar mask without an approval"
if $DBMATE --url "${DST_URL}?sslmode=disable" --migrations-dir db/migrations --no-dump-schema up > "$WORK/up1.log" 2>&1; then
  cat "$WORK/up1.log"; echo "the mask migration ran without approval" >&2; exit 1
fi
grep -E "^(Applying|Applied)" "$WORK/up1.log" || true
grep -o "mask_aadhaar_IRREVERSIBLE: [^.]*\." "$WORK/up1.log" | head -1
applied=$(psql "$DST_URL" -X -tAc "SELECT count(*) FROM schema_migrations")
full=$(psql "$DST_URL" -X -tAc "SELECT count(*) FROM worker_profiles WHERE aadhaar_number IS NOT NULL")
[ "$applied" = "6" ] && [ "$full" = "3" ] || { echo "expected 6 migrations and 3 untouched numbers, got $applied and $full" >&2; exit 1; }
echo "refused as designed: 6 of 7 migrations applied, $full full numbers untouched"
bash db/ops/verify_migration.sh data "$SRC_URL" "$DST_URL"

step "5b. owner approves, dbmate up again"
run_sql "$DST_URL" -c "INSERT INTO migration_audit.approvals (name, approved_by, note) VALUES ('mask_aadhaar', 'rehearsal', 'local rehearsal, no real data')"
$DBMATE --url "${DST_URL}?sslmode=disable" --migrations-dir db/migrations --no-dump-schema up
files=$(ls db/migrations/*.sql | wc -l | tr -d ' ')
applied=$(psql "$DST_URL" -X -tAc "SELECT count(*) FROM schema_migrations")
[ "$applied" = "$files" ] || { echo "expected all $files migrations applied, got $applied" >&2; exit 1; }
echo "all $applied migrations applied"

step "6. verify"
bash db/ops/verify_migration.sh data "$SRC_URL" "$DST_URL"
run_sql "$DST_URL" -f db/ops/rehearsal/expectations.sql
echo "rehearsal expectations hold"

step "7. app role, then the smoke tests on the migrated data"
run_sql "$DST_URL" -f db/ops/create_app_role.sql
mutable=$(psql "$DST_URL" -X -tAc "SELECT has_table_privilege('localjobs_app', 'public.credit_ledger', 'UPDATE')")
[ "$mutable" = "f" ] || { echo "the app role can rewrite credit_ledger" >&2; exit 1; }
for t in db/tests/[0-9][0-9]_*.sql; do
  [ "$(basename "$t")" = "00_helpers.sql" ] && continue
  run_sql "$DST_URL" -f db/tests/00_helpers.sql -f "$t" >/dev/null
  echo "pass  $(basename "$t")"
done

step "rehearsal complete"
