#!/usr/bin/env bash
# Database checks against a throwaway database on a local PostgreSQL 16.
#
#   docker run --rm -d -p 54329:5432 -e POSTGRES_PASSWORD=postgres --name localjobs-pg16 postgres:16
#   npm run db:test
#
# TEST_ADMIN_URL  a superuser URL on that server (default below). A database named
#                 TEST_DB_NAME (default localjobs_test) is dropped and recreated.
# DBMATE          how to call dbmate (default: the project's devDependency).
# KEEP_DB=1       keep the database afterwards for poking around.
#
# What it proves, in order:
#   1. dbmate up applies every migration to an empty database;
#   2. every up section can run a second time without error;
#   3. the app role script and the seed are rerunnable;
#   4. the smoke tests in db/tests pass (as the app role, where it matters);
#   5. every down section works: roll all the way back, then up again.
set -euo pipefail

cd "$(dirname "$0")/../.."

ADMIN_URL="${TEST_ADMIN_URL:-postgres://postgres:postgres@localhost:54329/postgres}"
DB_NAME="${TEST_DB_NAME:-localjobs_test}"
DB_URL="${ADMIN_URL%/*}/${DB_NAME}"
DBMATE="${DBMATE:-npx --no-install dbmate}"
# Reruns print "already exists, skipping" for every object; only warnings matter here.
export PGOPTIONS="-c client_min_messages=warning"

psql_db() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
dbmate_db() { $DBMATE --url "${DB_URL}?sslmode=disable" --migrations-dir db/migrations --no-dump-schema "$@"; }
step() { printf '\n== %s\n' "$*"; }

step "fresh database ${DB_NAME}"
psql "$ADMIN_URL" -X -q -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)" \
  -c "CREATE DATABASE ${DB_NAME}"
psql_db -tAc "SELECT version()"

# DEPLOY.md creates the app role on the empty database, before the first deploy migrates it.
step "app role on the empty database (the runbook's order)"
psql_db -f db/ops/create_app_role.sql
echo "ok"

step "dbmate up"
dbmate_db up

step "every up section again"
for f in db/migrations/*.sql; do
  awk '/^-- migrate:up/{on=1; next} /^-- migrate:down/{on=0} on' "$f" | psql_db -f - >/dev/null
  echo "rerun ok  $(basename "$f")"
done

step "app role and seed, twice each"
psql_db -f db/ops/create_app_role.sql
psql_db -f db/ops/create_app_role.sql
# Re-running after the migrations is what makes the ledger and the admin log append-only.
mutable=$(psql_db -tAc "SELECT has_table_privilege('localjobs_app', 'public.credit_ledger', 'UPDATE')
                           OR has_table_privilege('localjobs_app', 'public.admin_logs', 'DELETE')")
if [ "$mutable" != "f" ]; then
  echo "the app role can still rewrite credit_ledger or admin_logs" >&2
  exit 1
fi
psql_db -f db/seed.sql >/dev/null
psql_db -f db/seed.sql >/dev/null
echo "ok"

step "smoke tests"
for t in db/tests/[0-9][0-9]_*.sql; do
  [ "$(basename "$t")" = "00_helpers.sql" ] && continue
  psql_db -f db/tests/00_helpers.sql -f "$t" >/dev/null
  echo "pass  $(basename "$t")"
done

step "roll back every migration, then up again"
count=$(ls db/migrations/*.sql | wc -l | tr -d ' ')
for _ in $(seq "$count"); do dbmate_db rollback; done
left=$(psql_db -tAc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'")
if [ "$left" != "0" ]; then
  echo "rollback left ${left} tables behind" >&2
  exit 1
fi
dbmate_db up >/dev/null
psql_db -f db/ops/create_app_role.sql
psql_db -f db/tests/00_helpers.sql -f db/tests/02_payments_and_credits.sql >/dev/null
echo "rollback and re-apply ok"

if [ "${KEEP_DB:-0}" != "1" ]; then
  psql "$ADMIN_URL" -X -q -c "DROP DATABASE ${DB_NAME} WITH (FORCE)"
fi
step "all database checks passed"
