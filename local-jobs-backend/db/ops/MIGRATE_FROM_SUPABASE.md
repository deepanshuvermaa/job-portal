# Moving the data from Supabase to Railway PostgreSQL 16

This is the owner's runbook for the cutover window. It copies every row from the old Supabase database into a new Railway PostgreSQL 16 database, then runs the migrations that clean the data up. Nothing is ever written to Supabase, so until you switch the API over, going back costs nothing.

You can rehearse the whole procedure on your laptop first, and you should:

```bash
cd local-jobs-backend
npm ci
bash db/ops/rehearse.sh        # about a minute; needs Docker
```

The rehearsal follows the steps below exactly, against a fake "Supabase" built from `archive/sql` plus sample rows. Section 9 lists what it proves.

## 1. Before the window

1. **Railway:**
   - Create a PostgreSQL service on **version 16**.
   - From its Variables tab, copy the owner connection URL (user `postgres`). On your laptop, use the public URL (TCP proxy). This document calls it `TARGET_URL`.
2. **Supabase:**
   - Copy the **Session pooler** connection string (Project Settings → Database). It's the one on port 5432 with user `postgres.<project-ref>`.
   - Use it as `SOURCE_URL`, with `?sslmode=require` appended.
   - The direct host is IPv6-only on many plans and often unreachable from Docker. The transaction pooler (port 6543) does not work with `pg_dump`.
3. **Tools:**
   - Docker, so you can run `pg_dump` and `psql` version 16 without installing them.
   - `npx dbmate`, from `local-jobs-backend` after `npm ci`.
   - A local `psql` of any recent version, used by the check scripts.
4. **Read-only checks on Supabase** (SQL editor). If either query returns rows, read section 7 before the window.

   ```sql
   select razorpay_order_id, count(*) from credit_transactions
    where razorpay_order_id is not null group by 1 having count(*) > 1;
   select razorpay_payment_id, count(*) from credit_transactions
    where razorpay_payment_id is not null group by 1 having count(*) > 1;
   ```

5. **Deploy order.** The backend that writes only `aadhaar_last4` (stream S1) must be the version deployed at the end of the window. Step 9 makes it impossible to store a full Aadhaar number, and an older backend would then fail on uploads.

## 2. Variables for the commands below

```bash
cd local-jobs-backend
export SOURCE_URL='postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require'
export TARGET_URL='postgres://postgres:<password>@<railway-proxy-host>:<port>/railway'
WORK="$HOME/localjobs-cutover"; mkdir -p "$WORK"
```

`$WORK` will hold a copy of every user's data, including phone numbers and Aadhaar numbers.
- Keep it on an encrypted disk.
- Never put it in the repo or a shared folder.
- Delete it once the retention decision in step 11 is made.

## 3. The window, step by step

**Step 1. Stop writes.** Scale the API service and the worker to zero replicas on the current deployment. From here on, Supabase does not change.

**Step 2. Keep a full safety copy of the old data**, schema plus data:

```bash
docker run --rm postgres:16 pg_dump "$SOURCE_URL" --schema=public -Fc > "$WORK/supabase_public_full.dump"
```

**Step 3. Dump the data only.** This is what gets restored:

```bash
docker run --rm postgres:16 pg_dump "$SOURCE_URL" --data-only --schema=public > "$WORK/data.sql"
grep -c '^COPY ' "$WORK/data.sql"     # number of tables dumped (23 expected)
```

**Step 4. Create the schema on Railway: the baseline only.** It is recorded in `schema_migrations` like any other migration.

```bash
mkdir -p "$WORK/baseline"
cp db/migrations/20261219000000_baseline.sql "$WORK/baseline/"
npx dbmate --url "$TARGET_URL" --migrations-dir "$WORK/baseline" --no-dump-schema up
```

**Step 5. Check that every old column has a place in the new schema.**

```bash
bash db/ops/verify_migration.sh columns "$SOURCE_URL" "$TARGET_URL"
```

It must print `PASS`. If it lists missing columns:
- stop and keep running on Supabase (scale it back up);
- the baseline needs those columns added by a developer, and the window restarts from step 4 on a fresh Railway database.

Do not add columns by hand.

**Step 6. Restore the rows**, in one transaction:

```bash
docker run --rm -i -e PGOPTIONS="-c session_replication_role=replica" postgres:16 \
  psql "$TARGET_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f - < "$WORK/data.sql" > /dev/null
psql "$TARGET_URL" -c "ANALYZE"
```

`session_replication_role=replica` switches triggers off for the copy. Without that:
- the application counters and ratings would be counted a second time;
- foreign keys would demand a particular table order.

It needs a superuser connection, which Railway's `postgres` user is. If anything fails, nothing is kept; fix the problem and run the step again.

**Step 7. Run the migrations.**

```bash
npx dbmate --url "$TARGET_URL" --migrations-dir db/migrations --no-dump-schema up
```

On real data this applies five more migrations and then **stops at `mask_aadhaar_IRREVERSIBLE` with an error**. That is intended: the error message says how many full Aadhaar numbers are stored. The migrations before it are committed.

The NOTICE and WARNING lines report the cleanup: statuses normalized, duplicate balances merged, and foreign keys left unvalidated because of orphan rows.

**Step 8. Verify.**

```bash
bash db/ops/verify_migration.sh data "$SOURCE_URL" "$TARGET_URL"
```

Every line must be `PASS` or `WARN`. It checks:
- row counts per table (merged duplicate balances are accounted for);
- completed payments, credits and amounts, identical on both sides;
- application and view counters, and ratings;
- every status in the canonical vocabulary;
- every employer's balance equals the sum of its credit ledger. Existing balances become an `opening_balance` ledger row.

At this point a `WARN` saying the Aadhaar mask is not applied yet is expected. For other WARNs, see section 6.

**Step 9. Approve and apply the Aadhaar mask.**

1. Take a backup of the Railway database first (Railway: Backups → create, or `pg_dump -Fc` as in step 2, against `TARGET_URL`).
2. Record the approval with your name and the backup id. This row is the audit record of who approved the irreversible step, and when:

   ```bash
   psql "$TARGET_URL" -c "INSERT INTO migration_audit.approvals (name, approved_by, note)
                          VALUES ('mask_aadhaar', '<your name>', 'backup <id> taken <date>')"
   npx dbmate --url "$TARGET_URL" --migrations-dir db/migrations --no-dump-schema up
   bash db/ops/verify_migration.sh data "$SOURCE_URL" "$TARGET_URL"
   ```

3. This second `dbmate up` applies the mask and then every later migration, so that `schema_migrations` ends with one row per file in `db/migrations`. Some of the later ones also tidy data. For example, `one_open_interview_per_application` keeps only the newest open interview per application and cancels the older ones.
   Timing: on a test database of 250k workers, 100k jobs and 1M applications, the whole run took under a minute, the longest single migration 12 s. Writes are stopped, so the table locks they take do not matter here.
4. Expect `PASS  no full Aadhaar number left in the target` and `PASS  aadhaar_last4 matches …`.

Don't leave this for later. Until it runs, every deploy's pre-deploy step (`npm run db:migrate`) stops at the same gate and the deploy fails.

**Step 10. Create the app role and connect the services.**

1. Create the role. The schema is complete at this point, so one run grants everything:

   ```bash
   psql "$TARGET_URL" -v ON_ERROR_STOP=1 -f db/ops/create_app_role.sql
   psql "$TARGET_URL" -c "ALTER ROLE localjobs_app WITH LOGIN PASSWORD '<new password from your password manager>'"
   psql "$TARGET_URL" -tAc "SELECT has_table_privilege('localjobs_app', 'public.credit_ledger', 'UPDATE')"
   ```

   The last command must print `f`: the app can add ledger rows but never rewrite them.

2. On Railway, set these variables, using the private network hostname for both URLs:

   | Service | Variable | Value |
   |---|---|---|
   | API | `DATABASE_URL` | `postgres://localjobs_app:<password>@<private-host>:5432/railway` |
   | API | `MIGRATION_DATABASE_URL` | the owner URL. It is used only by the pre-deploy command. Railway's private network has no TLS; if the pre-deploy log says "SSL is not enabled on the server", append `?sslmode=disable` |
   | API | `DATABASE_SSL` | `false` on the private network |
   | Worker | `DATABASE_URL` | the same app-role URL. The worker gets no owner URL |

3. Set the API service's **pre-deploy command** to `npm run db:migrate`. `dbmate` is a runtime dependency, so it survives the build's pruning. On this first deploy it finds nothing left to apply.
4. Deploy the API and the worker, then scale them back up. The rest of the service setup (start commands, domains, the first admin) is in `docs/runbooks/DEPLOY.md`.

**Step 11. Smoke-check the live app.** Log in as a worker and as an employer, open the job feed, apply to a job, and buy a credit pack in Razorpay test mode if you can.

Then:
- **Fallback:** keep the Supabase project paused, not deleted, for an agreed number of days.
- **Disposal:** delete `$WORK` and the safety dump when you decide the fallback period is over.

## 4. Railway setup, for later deploys

- **API service:**
  - pre-deploy command `npm run db:migrate` (runs `dbmate up` as the owner);
  - variables `DATABASE_URL` (app role), `MIGRATION_DATABASE_URL` (owner, pre-deploy only) and `DATABASE_SSL`.
- **Worker service:** `DATABASE_URL` (app role) only.
- **After a migration that adds tables or functions,** rerun `db/ops/create_app_role.sql`. The role's default privileges already cover new objects, so this is a safety net, not a requirement. The script is safe to run any number of times.

## 5. Reviewing what the migrations changed

Everything the cleanup touched is kept in the `migration_audit` schema. The app cannot read it.

```sql
select table_name, column_name, old_value, new_value, count(*)
  from migration_audit.normalized_values group by 1, 2, 3, 4 order by 1, 2;
select table_name, reason, row_data from migration_audit.removed_rows;   -- merged duplicate balances
select constraint_name, orphan_count from migration_audit.orphans;       -- see section 6
select * from migration_audit.approvals;
```

**How duplicate balances were resolved:** the largest balance was kept, so paid credits are never lost. `credits_used` became the largest value among the copies. Check `removed_rows` if a customer asks about their balance.

## 6. Orphans

The old database had no foreign keys on the payment and interview tables, so a row can point at a user who was hard-deleted. Such rows are kept, and their foreign key is left `NOT VALID`:
- new rows are still checked;
- old ones are listed by `verify_migration.sh` as `WARN`.

A balance row without a user also has no ledger row.

To clear them once you have looked at them (example for `credits`):

```sql
select * from credits c where not exists (select 1 from users u where u.id = c.employer_id);
delete from credits c where not exists (select 1 from users u where u.id = c.employer_id);
alter table credits validate constraint credits_employer_id_fkey;
```

Leaving them is also fine; nothing in the app reads them.

## 7. If the constraints migration stops on duplicate Razorpay ids

The constraints migration refuses to guess which payment is real. Look at the rows in Railway:

```sql
select * from credit_transactions where razorpay_order_id in (
  select razorpay_order_id from credit_transactions group by 1 having count(*) > 1);
```

Check each order in the Razorpay dashboard. Delete the row that has no captured payment, or set its `razorpay_order_id` to the real id. Then rerun step 7; the migration starts again from where it stopped.

## 8. Rollback

- **Before step 10:** nothing has changed for users. Scale the old API back up against Supabase. Drop and recreate the Railway database before trying again.
- **After step 10:** pointing the services back at Supabase loses whatever was written to Railway since the switch. Reconcile those rows by hand.

The `down` sections of the migrations are for development databases. They are no route back for production data, and `mask_aadhaar_IRREVERSIBLE` cannot be undone except from the backup taken in step 9.

## 9. What the rehearsal proves

`bash db/ops/rehearse.sh` builds a PostgreSQL 15 "Supabase" (set `SRC_IMAGE=postgres:16` if the 15 image is not at hand; the data dumps the same) from `archive/sql` (the same scripts production ran) plus `db/ops/rehearsal/legacy_drift.sql` and `sample_data.sql`. The sample rows have dirty statuses, duplicate and negative balances, orphans, and three full Aadhaar numbers; all of them are invented. The rehearsal then runs steps 3–10 against a PostgreSQL 16 container and checks:
- every column of the source fits the baseline, and every row arrives (credits: 7 rows become 5 after merging duplicates);
- payments, counters and ratings are identical before and after;
- every status is canonical, with the exact mappings asserted in `rehearsal/expectations.sql`;
- every employer's balance equals its ledger sum through the `opening_balance` rows;
- the Aadhaar migration refuses without the approval row (6 of 7 migrations applied, numbers untouched), then succeeds after the approval `INSERT`, leaving only the correct last four digits, and every later migration applies on top (one `schema_migrations` row per file in `db/migrations`);
- the app role cannot rewrite `credit_ledger`;
- the smoke tests in `db/tests` pass on the migrated data, as the app role;
- running the rehearsal a second time recreates both databases from scratch and passes again.
