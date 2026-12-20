# Archived SQL: do not run

These are the five hand-run SQL scripts that gave the old Supabase database its shape, before the project had migrations. Paths match where each file used to live.

**None of them should ever be run again.**
- Several drop tables.
- Several contradict one another.
- One (`SCHEMA_UPDATES.sql`) does not even parse.

The schema now lives in `local-jobs-backend/db/migrations` (dbmate, PostgreSQL 16). `db/ops/rehearse.sh` reads five of these files to rebuild a copy of the old database for rehearsing the data move; that is their only remaining use.

## Files that shaped production

The baseline migration was rebuilt from these, in this order:

| File | What it did |
|---|---|
| `MIGRATION_FIREBASE_AUTH.sql` | **Dropped every table** and recreated them with TEXT user ids for Firebase UIDs. It disabled row level security and created the updated_at, application-count and rating triggers. |
| `local-jobs-backend/MIGRATION_CONNECTIONS.sql` | Added `connections`, the admin-moderated contact sharing between a worker and an employer. |
| `local-jobs-backend/SCHEMA_UPDATES.sql` | Added `job_templates`, `job_views`, `referrals`, `application_limits` and some profile columns. It uses the reserved word `references` as a column name, so it fails as written. |
| `local-jobs-backend/src/migrations/phase1_platform_upgrade.sql` | Added credits, credit transactions, subscriptions, scheduled interviews, job alerts, testimonials and worker boosts, with no foreign keys or status checks. It also inserted four testimonials. |
| `URGENT_FIX_JOBS_TABLE.sql` | Widened the `jobs.status` check to include `pending` and `active`, added `approved_at`/`approved_by`, and set every draft job to open. |

Every other pre-migration script was deleted: superseded attempts, the original Supabase Auth schema and one-off fixes. They remain in git history before this change. Delete this folder too once the one-time data move off Supabase is done (`local-jobs-backend/db/ops/MIGRATE_FROM_SUPABASE.md`).
