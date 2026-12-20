# Database

LocalJobs runs on **PostgreSQL 16** (Railway in production). The schema is managed with [dbmate](https://github.com/amacneil/dbmate) migrations, and the API reaches the database through Kysely, typed from `src/platform/db/database.types.ts`.

| Path | What it is |
|---|---|
| `migrations/` | Ordered dbmate migrations (`-- migrate:up` / `-- migrate:down`). |
| `seed.sql` | Invented demo data for local development. Never for production. |
| `tests/` | SQL smoke tests and `run.sh`, which also checks idempotency and rollback. |
| `ops/create_app_role.sql` | Creates the least-privilege role `localjobs_app` that the API connects as. |
| `ops/MIGRATE_FROM_SUPABASE.md` | The owner's runbook for moving production data off Supabase. |
| `ops/verify_migration.sh`, `ops/rehearse.sh`, `ops/rehearsal/` | Checks for that move, and a local rehearsal of it. |
| `CONTRACT_NOTES.md` | What the API can rely on: vocabularies, functions, error codes, privileges. |

The legacy SQL scripts are in `/archive/sql` for reference only. Don't run them.

## Two connection URLs

| Variable | Role | Used by |
|---|---|---|
| `MIGRATION_DATABASE_URL` | the database owner | `npm run db:migrate`, `npm run db:types`, the ops scripts |
| `DATABASE_URL` | `localjobs_app` (DML and function calls only, no DDL) | the API and the worker at runtime |

Locally, both can point at the same superuser.

## Local setup

```bash
docker run --rm -d --name localjobs-pg16 -p 54329:5432 -e POSTGRES_PASSWORD=postgres postgres:16
cd local-jobs-backend && npm ci

export MIGRATION_DATABASE_URL='postgres://postgres:postgres@localhost:54329/postgres?sslmode=disable'
npm run db:migrate
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/ops/create_app_role.sql
psql "$MIGRATION_DATABASE_URL" -c "ALTER ROLE localjobs_app WITH LOGIN PASSWORD 'localjobs_app'"
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql

export DATABASE_URL='postgres://localjobs_app:localjobs_app@localhost:54329/postgres'
```

dbmate's Postgres driver asks for TLS by default; keep `?sslmode=disable` on local URLs.

## Running the checks

```bash
npm run db:test
```

It needs a local PostgreSQL 16 on port 54329. Set `TEST_ADMIN_URL` to use another server; `KEEP_DB=1` keeps the test database afterwards.

In a throwaway database it:
1. applies every migration;
2. runs each up section a second time;
3. runs the app-role script and the seed twice;
4. runs the smoke tests in `tests/`, as `localjobs_app` wherever privileges matter;
5. rolls everything back and applies it again.

S1's Vitest setup applies the same migrations to a Testcontainers PostgreSQL 16.

## Adding a migration

```bash
npm run db:new -- add_job_shift_times      # creates migrations/<timestamp>_add_job_shift_times.sql
```

Rules for every migration:
1. **Write both sections.** `-- migrate:down` undoes the up section on a development database. Where the data cannot come back (the Aadhaar mask), the down section says so.
2. **Make the up section rerunnable** where you can: `IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP … IF EXISTS` before re-adding a constraint. `run.sh` executes every up section twice.
3. **Keep it pure dbmate format.**
   - Use only the two section markers. Add `transaction:false` only for `CREATE INDEX CONCURRENTLY`.
   - No psql meta-commands. The test harness sends each up section as a single query.
4. **New functions:**
   - `SECURITY INVOKER`, `SET search_path = ''`, schema-qualified names.
   - `REVOKE EXECUTE … FROM PUBLIC`. The app role gets `EXECUTE` through default privileges and `create_app_role.sql`.
   - Report errors as `RAISE EXCEPTION '<CODE>'` using a code from CONTRACTS.md §4.
5. **Constraints and data:**
   - Invariants belong in the database: CHECK, UNIQUE, foreign keys, and SQL functions for anything read-modify-write.
   - No row level security. Access control is the app role plus the API.
   - New money columns are integer **paise**, named `*_paise`. Existing rupee columns stay as they are.
   - Normalize data before adding a constraint. Copy what you change into `migration_audit`.
   - `pg_trgm` is the only extension allowed.
6. **Never edit a migration that has run in production.** Add a new one.
7. **After the migration,** run `npm run db:test`, then `npm run db:types`, and commit the regenerated `src/platform/db/database.types.ts`.

## Generating the TypeScript types

```bash
npm run db:types
# = kysely-codegen --dialect postgres --url 'env(MIGRATION_DATABASE_URL)' \
#     --numeric-parser number --date-parser string \
#     --include-pattern 'public.*' --exclude-pattern public.schema_migrations \
#     --out-file src/platform/db/database.types.ts
```

Effect of the flags:
- NUMERIC and INT8 come out as `number`;
- DATE comes out as `string`;
- timestamptz stays `Date`.

The API sets the matching `pg` type parsers.

## Railway

- **API service:**
  - pre-deploy command `npm run db:migrate`;
  - variables `DATABASE_URL` (app role), `MIGRATION_DATABASE_URL` (owner, used only by the pre-deploy step) and `DATABASE_SSL=false` on the private network.
  - The build must keep devDependencies, because `dbmate` is one.
- **Worker service:** `DATABASE_URL` only.
- **App role:**
  - Run `db/ops/create_app_role.sql` once after the first migrate.
  - Run it again after any migration that adds tables or functions. That rerun is a safety net; default privileges already cover new objects.
  - The owner sets the role's password once with `ALTER ROLE localjobs_app WITH LOGIN PASSWORD '…'`.
- **Gated migration:** while `mask_aadhaar_IRREVERSIBLE` waits for its approval row, `dbmate up`, and so every deploy, stops there. Approve it during the cutover (`ops/MIGRATE_FROM_SUPABASE.md`, step 9).
- **Retention:** the worker should call `select purge_old_otps(30)` and `select purge_old_job_views(180)` daily. Pick the windows with the owner.

## Migrations and their rollback notes

| Migration | What it does | Down section |
|---|---|---|
| `20261219000000_baseline` | The legacy schema rebuilt from `archive/sql`, plus the columns the code uses that no script created. Trigger functions are hardened. | Drops every application table. Development only. |
| `20261219000100_constraints` | Normalizes statuses, merges duplicate balances, then adds status CHECKs and NOT NULL, UNIQUE on credits and Razorpay ids, foreign keys on the Phase 1 tables, A2 columns, and `updated_at` with triggers. | Drops those constraints, columns and triggers and restores the legacy CHECKs as NOT VALID. Normalized values stay normalized; the originals are in `migration_audit.normalized_values`. |
| `20261219000200_soft_delete_audit` | `deleted_at`, consent columns (A11), `admin_logs` targets, `ON DELETE` rules, retention functions. | Restores the legacy `ON DELETE` rules and drops the columns and functions. |
| `20261219000300_credit_ledger_and_rpcs` | `credit_ledger` with opening balances, and the contract functions. | Drops the functions and the ledger, losing ledger history. Development only. |
| `20261219000400_indexes_search` | Feed index, `pg_trgm` search indexes, OTP and notification indexes. | Drops the indexes and the extension. Safe. |
| `20261219000500_aadhaar_last4` | `aadhaar_last4` and the approvals table. | Drops both. |
| `20261219000600_mask_aadhaar_IRREVERSIBLE` | Copies the last four digits, wipes every full Aadhaar number, and forbids storing one again. Gated by owner approval on real data. | Drops the CHECK only. The numbers come back only from the backup taken before it ran. |
