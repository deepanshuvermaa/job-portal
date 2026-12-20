# Database contract notes

What the database provides to the API, as built by `db/migrations` on PostgreSQL 16. It covers CONTRACTS.md §1–§3 and §6 (A2, A5, A6, A11, A12, A14). Where this file and the migrations disagree, the migrations win; tell the supervisor.

Column types for every table are in the generated `src/platform/db/database.types.ts` (kysely-codegen, `--numeric-parser number --date-parser string`). This file covers what that one can't show: vocabularies, function behaviour, privileges, and the reasoning behind each choice.

## 1. Tables

There are 24 tables in `public`, plus dbmate's `schema_migrations`.

| Group | Tables |
|---|---|
| People | `users`, `worker_profiles`, `employer_profiles` |
| Hiring | `jobs`, `applications`, `connections`, `scheduled_interviews`, `saved_jobs`, `job_templates`, `job_views`, `job_alert_preferences`, `application_limits` |
| Money | `credits` (one balance row per employer), `credit_transactions` (one row per Razorpay order), `credit_ledger` (append-only history), `subscriptions`, `worker_boosts` |
| Trust | `reviews`, `reports`, `admin_logs`, `notifications`, `otp_verifications` |
| Content | `testimonials` |
| Retired | `referrals` (referrals are cut; the table stays so old rows survive the move) |

**Ids:**
- `users.id` is the Firebase UID (`text`). Every user reference is `text`.
- Legacy tables use `text` ids generated with `gen_random_uuid()::text`.
- The Phase 1 tables (`credits`, `credit_transactions`, `subscriptions`, `scheduled_interviews`, `job_alert_preferences`, `testimonials`, `worker_boosts`) and `credit_ledger` use `uuid` ids.

**`migration_audit` schema:** owner-only, not used by the app. It holds:
- `normalized_values`: the old values of every row a migration changed;
- `removed_rows`: merged duplicate rows, as JSON;
- `orphans`: foreign keys that could not be validated;
- `approvals`: named approvals for gated migrations.

## 2. Status vocabularies

Each column has a CHECK and is `NOT NULL`. Constraint names are `<table>_<column>_check`, except `users_role_check`.

| Column | Values | Default | Values normalized by the `constraints` migration |
|---|---|---|---|
| `users.role` | worker, employer, admin | — | — |
| `worker_profiles.verification_status`, `employer_profiles.verification_status` | pending, approved, rejected | pending | verified → approved; NULL or unknown → pending |
| `jobs.status` | draft, open, closed, filled, cancelled | **draft** (was open) | pending → draft; active, approved → open; rejected → cancelled; expired → closed; NULL or unknown → draft |
| `applications.status` | pending, shortlisted, hired, rejected, withdrawn | pending | NULL or unknown → pending |
| `connections.status` | pending, approved, rejected | pending | NULL or unknown → pending |
| `credit_transactions.status` | pending, completed, failed | pending | NULL → pending; unknown (e.g. `success`) → failed |
| `subscriptions.status` | pending, active, cancelled, expired | **pending** (was active) | NULL or unknown → expired |
| `scheduled_interviews.status` | scheduled, completed, cancelled, no-show | scheduled | upcoming, confirmed, NULL → scheduled; unknown → cancelled |
| `reports.status` | pending, investigating, **reviewed**, resolved, dismissed | pending | NULL or unknown → pending |

How the `applications.status` set was derived: it is every value the backend or frontend writes (`pending` on insert, then `shortlisted`, `hired`, `rejected`, `withdrawn`). The frontend type `ApplicationStatus` (`sent | viewed | call-received | selected`) is never written or compared against, so it is dead.

Why `reports.status` includes `reviewed`: `AdminReports.tsx` writes it, and the legacy CHECK rejected it, which was a live bug. That table is outside CONTRACTS §2.

What the frontend reads that the database never stores:
- `credit_transactions.status = 'success'` in `CreditPurchase.tsx`; the stored value is `completed`.
- `jobs.status = 'rejected'` in `AdminAllJobs.tsx`; admin rejection stores `cancelled`.

## 3. Columns added

**Production drift.** The code reads or writes these columns, but no legacy SQL file defines them. They are added in the baseline, so a restore from the old database finds them.

| Column | Type | Used by |
|---|---|---|
| `worker_profiles.minimum_salary` | integer (rupees/month) | register/worker, profile edit, browse |
| `worker_profiles.joining_days` | text (the form sends a string) | register/worker, profile edit |
| `worker_profiles.contact_phone` | text | register/worker, profile edit |
| `worker_profiles.expected_salary` | numeric(10,2) | read by job recommendations (`app.ts`); S1 should switch to `minimum_salary` |
| `employer_profiles.contact_phone` | text | register/employer, profile edit |
| `employer_profiles.visiting_card_url` | text | `/employers/upload-document` |
| `employer_profiles.company_logo_url` | text | already in SCHEMA_UPDATES.sql; public logos |
| `jobs.department`, `role`, `incentives`, `working_days`, `qualification`, `gender_preference`, `contact_person`, `interview_location` | text | `PostJob.tsx` |
| `jobs.perks` | text[] | `PostJob.tsx` |
| `jobs.min_age`, `jobs.max_age` | integer | `PostJob.tsx` |
| `notifications.data` | jsonb | `interviews.ts` and `jobAlerts.ts` write `data`. The legacy column is `metadata`, and S1 moves to it. Kept for compatibility |

**Contract columns:**
- **A2:**
  - `credit_transactions.plan text`;
  - `subscriptions.razorpay_order_id text UNIQUE`;
  - `subscriptions.started_at timestamptz DEFAULT now()`, which already existed.
- **A11:**
  - `users.terms_accepted_at timestamptz`;
  - `users.terms_version text`;
  - `users.whatsapp_opt_in boolean NOT NULL DEFAULT false`;
  - `users.whatsapp_opt_in_at timestamptz`.
- **§3, soft delete:** `deleted_at timestamptz` on `users`, `jobs`, `worker_profiles` and `employer_profiles`. The partial index `idx_jobs_live_status_created` covers live jobs.
- **§3, Aadhaar:**
  - `worker_profiles.aadhaar_last4 text CHECK (~ '^[0-9]{4}$')`.
  - After `mask_aadhaar_IRREVERSIBLE`, `aadhaar_number` is always NULL, enforced by `CHECK (aadhaar_number IS NULL)`.
- **Audit:** `admin_logs.target_type text` and `admin_logs.target_id text`. The brief's `ip` is the existing `ip_address varchar(45)`, kept so current code keeps working. `created_at` is now `NOT NULL`.
- **`updated_at`:** added, with a trigger, on every table the app updates. Append-only tables (`saved_jobs`, `job_views`, `admin_logs`, `credit_ledger`) and `referrals` don't have it.

**Private documents (§3):** `cld:` references go into the existing `*_url` text columns. No schema change was needed.

**Known schema/code mismatches**, for S1, unchanged here:
- `jobs.location` is `NOT NULL`, but `PostJob.tsx` sends `null` when the field is blank. Default it to the city, or validate it.
- `app.ts` filters reviews on `reviewed_user_id`; the column is `reviewee_id`.

## 4. Functions (CONTRACTS §1)

All functions:
- are `plpgsql` (`increment_job_views` is `sql`);
- are `SECURITY INVOKER`, with `SET search_path = ''` and fully qualified names;
- have `EXECUTE` revoked from `PUBLIC` and granted to `localjobs_app` by `db/ops/create_app_role.sql`.

Errors are `RAISE EXCEPTION '<CODE>'`: SQLSTATE `P0001`, and the message is exactly the code.

| Signature (from `pg_get_function_arguments`) | Returns | Errors |
|---|---|---|
| `apply_payment(p_order_id text, p_payment_id text, p_employer_id text DEFAULT NULL)` | `integer`: credits added; 0 if the order was already completed | `PAYMENT_INVALID` |
| `spend_credit(p_employer_id text, p_reason text, p_ref_id text)` | `integer`: balance after | `INSUFFICIENT_CREDITS` |
| `refund_credit(p_employer_id text, p_reason text, p_ref_id text)` | `integer`: balance after | — |
| `grant_credits(p_employer_id text, p_amount integer, p_reason text, p_ref_id text)` | `integer`: balance after | `VALIDATION_ERROR` (amount ≤ 0 or NULL) |
| `apply_to_job(p_job_id text, p_worker_id text, p_cover_letter text, p_expected_salary numeric, p_daily_limit integer)` | `text`: application id | `NOT_FOUND`, `JOB_NOT_OPEN`, `ALREADY_APPLIED`, `DAILY_LIMIT_REACHED` |
| `increment_job_views(p_job_id text)` | `void` | — |
| `purge_old_otps(p_days integer)` | `integer`: rows deleted | `VALIDATION_ERROR` (days < 1 or NULL) |
| `purge_old_job_views(p_days integer)` | `integer`: rows deleted | `VALIDATION_ERROR` (days < 1 or NULL) |

`change_credits(p_employer_id text, p_delta integer, p_used_delta integer, p_reason text, p_ref_id text)` is the shared body of spend, refund and grant. It is not part of the contract; don't call it from the API.

From Kysely: `` sql<number>`select apply_payment(${orderId}, ${paymentId}, ${employerId})` ``. A `NULL` employer id means "don't check the employer"; that is the webhook path.

### `apply_payment`

1. Locks the `credit_transactions` row for `p_order_id`.
2. Raises `PAYMENT_INVALID`, changing nothing, if:
   - no row exists; or
   - `p_employer_id` is given and differs from the row's employer. This is checked before the already-completed shortcut (A6).
3. Returns 0 if the status is already `completed`.
4. Otherwise sets `status = 'completed'` and `razorpay_payment_id = p_payment_id`. It completes from `pending` **or `failed`** (A12): Razorpay can fail one attempt and capture a retry on the same order. If that payment id is already attached to another order, the unique violation becomes `PAYMENT_INVALID`.
5. Adds `credit_transactions.credits` to the balance. It creates the `credits` row if missing and writes the ledger row `reason 'payment'`, `ref_id = order id`. The amount never comes from a parameter.
6. If `plan IS NOT NULL` (A2):
   - every other `active` subscription of that employer becomes `expired`;
   - the `pending` subscription with the same `razorpay_order_id` becomes `active`, with `started_at = now()` and `expires_at = now() + 30 days`.

   If S1 didn't insert that pending row, credits are still granted and no subscription changes. The payment is never failed after the money is taken.
7. Concurrency: the order row lock makes a second call wait and then see `completed`. The employer's `credits` row lock serializes two plan payments for the same employer.

### `spend_credit`, `refund_credit` and `grant_credits` (A5)

1. Each one locks the employer's `credits` row. Refund and grant create the row if it's missing.
2. If a ledger row with the same `(reason, ref_id)` exists, the call changes nothing and returns the current balance. It does not raise, even for a retried spend at balance 0.
3. `ref_id NULL` means no deduplication.
4. Unique index: `credit_ledger_reason_ref_uidx ON credit_ledger(reason, ref_id) WHERE ref_id IS NOT NULL`.
5. A race on the same pair across employers hits the index. The function catches the violation, rolls back its sub-block, and returns the balance.
6. The same `ref_id` under a different `reason` is a separate event. Suggested reasons:
   - `interview_spend` and `interview_refund` (ref: interview id);
   - `subscription_renewal`;
   - `free_monthly` (ref: `<employer_id>:<YYYY-MM>`);
   - `admin_grant` (ref: `admin_logs` id).

   Reasons the database itself writes: `payment` (`apply_payment`), `opening_balance` (written once by the ledger migration for balances that existed before the ledger, ref `opening:<employer_id>`) and `seed` (demo data only).
7. Spend raises `INSUFFICIENT_CREDITS` when the balance is below 1 or no `credits` row exists.
8. Spend adds 1 to `credits_used`; refund subtracts 1, never below 0; grant leaves it alone.

### `apply_to_job`

Checks run in this order:
1. The job exists and isn't soft-deleted, else `NOT_FOUND`. The job row is taken `FOR SHARE`.
2. `status = 'open'`, else `JOB_NOT_OPEN`.
3. The worker has no application for this job, else `ALREADY_APPLIED`.
4. `p_daily_limit >= 1` and the worker's counter for today is below it, else `DAILY_LIMIT_REACHED`. It's a conditional upsert on `application_limits(worker_id, application_date)`.
5. The application is inserted with status `pending`. A lost race on the unique `(job_id, worker_id)` raises `ALREADY_APPLIED`.

"Today" is the **UTC** date, matching the rows the old code wrote. Any error rolls back the counter, so a refused application doesn't use up the allowance. The insert fires the existing `increment_application_count` trigger, which bumps `jobs.applications_count`.

### Ledger invariant

For every employer that exists in `users`, `sum(credit_ledger.delta) = credits.credits_remaining`. A `credits` row whose user was hard-deleted in the old database has no ledger; `verify_migration.sh` reports it.

The app role may `INSERT` into `credit_ledger` and `admin_logs` but not `UPDATE` or `DELETE` them.

## 5. Privileges (A14)

- There's no RLS, and there are no Supabase roles.
- The API connects as `localjobs_app`, created by `db/ops/create_app_role.sql`:
  - `SELECT`, `INSERT`, `UPDATE` and `DELETE` on every `public` table, except `schema_migrations` (no access), and `credit_ledger` and `admin_logs` (no `UPDATE`, `DELETE` or `TRUNCATE`);
  - `USAGE` and `SELECT` on sequences;
  - `EXECUTE` on functions;
  - no `CREATE` on the schema and no access to `migration_audit`;
  - role-level `statement_timeout = 10s` and `idle_in_transaction_session_timeout = 30s`.
- Default privileges give the same rights on objects that the owner creates later.
- Migrations run as the owner, through `MIGRATION_DATABASE_URL`.
- The only extension is `pg_trgm`, in `public`.

Foreign keys on money are `ON DELETE RESTRICT`: `credit_transactions`, `subscriptions` and `credit_ledger` → `users`. A user with payment history can't be hard-deleted (`23503`), so use `deleted_at`.

Other `ON DELETE` rules:
- Reports, the admin log and the "approved/verified by" columns use `SET NULL`.
- Reviews cascade with the reviewer and reviewee, and set the job and application to NULL.
- Activity tables (`credits`, `scheduled_interviews`, `job_alert_preferences`, `worker_boosts`) cascade with their user.

## 6. Deviations from CONTRACTS.md and the S2 brief

| What | Why |
|---|---|
| No `supabase/` folder, no RLS migration, no Supabase roles; dbmate files in `local-jobs-backend/db/` | A14 (owner decision), which supersedes the brief. |
| Migrations are named by purpose, not `0000`–`0007`. Soft delete runs before the RPC migration. | A14 removed the RLS step. Running soft delete first lets `apply_to_job` check `deleted_at` with a single definition, and no down section has to recreate it. The mask migration is `20261219000600_mask_aadhaar_IRREVERSIBLE`. |
| `apply_payment` completes `failed` orders too | A12, approved by the supervisor. |
| The mask migration is gated by a row in `migration_audit.approvals` | Approved by the supervisor. A file that `dbmate up` runs on every deploy needs a gate that works without a person present: it refuses on real data, and passes on empty databases (CI, tests). |
| No separate index on `credit_transactions(razorpay_order_id)` | The UNIQUE constraint's index serves the same lookups. |
| `reports.status` includes `reviewed` | The current admin UI writes it. |
| `subscriptions` and `jobs` status defaults changed to `pending` and `draft` | A row inserted without a status must not skip payment or moderation. Every code path sets the status explicitly. |
| `notifications.data` kept next to `metadata` | Current code writes `data`; S1 moves to `metadata`. |
| Baseline is reconstructed, not dumped | No `~/prod_schema.sql` was provided. `verify_migration.sh columns` proves before the restore that every production column exists in the target. |
| Legacy `SCHEMA_UPDATES.sql` can't run as written (`references` is a reserved word) | The baseline quotes it. Whether production ever got those columns is unknown; the column check answers that at cutover. |
