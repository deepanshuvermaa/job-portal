# Wave 1 contracts

These are the interfaces between streams. Build *to* them, even before the other side exists. If a contract is wrong or missing something, don't work around it: say so in your final report. The supervisor resolves changes.

## 1. Database functions (S2 defines; S1 calls them through Kysely)

**General rules:**
- All functions live in schema `public`.
- `EXECUTE` is revoked from `anon` and `authenticated`, and granted to `service_role`.
- `search_path` is pinned.
- Parameter types match the real column types (S2 documents them in `local-jobs-backend/db/CONTRACT_NOTES.md`). S1 passes strings and ints.
- Errors are raised as `RAISE EXCEPTION '<code>'` with SQLSTATE `P0001`. The message is exactly the code (listed in §4), so S1 maps `error.message` to an HTTP status.
- Every credit change writes one row to `credit_ledger` in the same transaction:
  `credit_ledger(id, employer_id, delta int, balance_after int, reason text, ref_id text, created_at timestamptz)`.

| Function | Returns | Behaviour |
|---|---|---|
| `apply_payment(p_order_id, p_payment_id, p_employer_id default null)` | `int`, credits added (0 if nothing applied) | Atomically flips `credit_transactions` from `pending` to `completed` for that order and stores the payment id. If `p_employer_id` is given it must match. Adds the transaction's credits (creates the `credits` row if missing) and writes the ledger row. A second call for the same order returns 0. Used by both `/payments/verify` and the webhook. |
| `spend_credit(p_employer_id, p_reason, p_ref_id)` | `int`, remaining balance | Decrements by 1 only if the balance is ≥ 1. Raises `INSUFFICIENT_CREDITS` otherwise. |
| `refund_credit(p_employer_id, p_reason, p_ref_id)` | `int`, new balance | Adds 1. |
| `grant_credits(p_employer_id, p_amount, p_reason, p_ref_id)` | `int`, new balance | For the free tier, admin grants and subscription renewals. Creates the `credits` row if missing. |
| `apply_to_job(p_job_id, p_worker_id, p_cover_letter, p_expected_salary, p_daily_limit)` | application `id` | In one transaction: the job must be `open` (else `JOB_NOT_OPEN`); no duplicate (else `ALREADY_APPLIED`); worker's daily count < limit (else `DAILY_LIMIT_REACHED`). Inserts the application and increments the daily counter. *Superseded 2026-12-21 (A37): the daily count is per IST day, and a job past `expiry_date` answers `JOB_NOT_OPEN`.* |
| `increment_job_views(p_job_id)` | `void` | Atomic `views_count = views_count + 1`. |

## 2. Canonical status values (S2 enforces with CHECKs; everyone uses them)

| Field | Allowed values |
|---|---|
| `worker_profiles.verification_status`, `employer_profiles.verification_status` | `pending`, `approved`, `rejected`. Existing `verified` rows migrate to `approved`. |
| `jobs.status` | `draft` (legacy: nothing creates it any more, A31), `open`, `closed`, `filled`, `cancelled` |
| `applications.status` | S2 derives the full set from every value the frontend and backend read or write today, and documents it. It must include at least `pending`, `shortlisted`, `hired`, `rejected`, `withdrawn`. |
| `connections.status` | `pending`, `approved`, `rejected` |
| `credit_transactions.status` | `pending`, `completed`, `failed` |
| `subscriptions.status` | `pending`, `active`, `cancelled`, `expired` |
| `scheduled_interviews.status` | `scheduled`, `completed`, `cancelled`, `no-show` |
| `users.role` | `worker`, `employer`, `admin`. `admin` is only ever set by SQL by the owner, never by the API. |

## 3. Columns

**S2 adds** every column the code uses that is missing from the schema files, at least:
- `worker_profiles.minimum_salary`
- `worker_profiles.joining_days`
- `employer_profiles.company_logo_url`

S2 greps the code for the full list.

**Aadhaar:**
- S2 adds `worker_profiles.aadhaar_last4 text`.
- A **separate, clearly marked migration** nulls out `aadhaar_number` after copying its last 4 digits. It is irreversible and needs the owner's approval before it is applied to production.
- S1 writes only `aadhaar_last4`, never `aadhaar_number`.

**Private documents:**
- Aadhaar front/back, PAN card, GST certificate, business licence and résumé are uploaded by S1 as Cloudinary `type: 'authenticated'`.
- S1 stores the Cloudinary **public_id** in the existing `*_url` column, prefixed `cld:` (for example `cld:job-platform/workers/<id>/aadhaar_front-171...`).
- Rows already stored with plain `https://` URLs stay readable until a later asset-migration task.
- The worker photo and company logo stay public URLs.

**Soft delete:** S2 adds `deleted_at timestamptz` to `users`, `jobs`, `worker_profiles` and `employer_profiles`. In Wave 1, S1 only has to filter out rows where `deleted_at IS NOT NULL` on public reads.

## 4. HTTP API (S1 provides; S3 and S4 consume)

**Response shape is unchanged:**
- Success: `{ success: true, data, message? }`
- Paginated: `{ success, data, pagination }`
  - *Superseded in part, 2026-12-21 (A38):* `page` stops at 200 on every paged list, and the lists named in A38 are paged now.
- Error: `{ success: false, error, errors? }`
- **Added:** `code` on every error response.
  - Codes: `VALIDATION_ERROR` (with `errors: [{ path, message }]`), `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `ACCOUNT_SUSPENDED`, `INSUFFICIENT_CREDITS`, `ALREADY_APPLIED`, `DAILY_LIMIT_REACHED`, `JOB_NOT_OPEN`, `PAYMENT_INVALID`, `INTERNAL`.
  - The `error` text is short and safe. It never contains raw database messages.

**Auth:**
- **`POST /api/firebase-auth/verify`** `{ firebaseToken, role? }`
  - `role` must be `worker` or `employer`, otherwise 400 `VALIDATION_ERROR`.
  - Existing users (including DB-assigned admins) log in through this same endpoint. The response shape is unchanged.
  - Inactive users get 403 `ACCOUNT_SUSPENDED`.
- **`POST /api/firebase-auth/register/worker`**
  - Requires `firebaseToken` and `full_name`.
  - Everything else is optional: `city`, `state`, `pincode`, `skills`, `experience_years`, `minimum_salary`, `joining_days`, `preferred_job_types`, `preferred_locations`, `bio`, `contact_phone`. Unknown fields are ignored.
- **`POST /api/firebase-auth/register/employer`**
  - Requires `firebaseToken` and `business_name`.
  - Everything else is optional: `business_type`, `city`, `state`, `pincode`, `address`, `contact_phone`, `gst_number`, `pan_number`, `description`, `industry`, `employee_count`.
- **`POST /api/firebase-auth/refresh-token`**: unchanged shape. Inactive users get 401.
  - *Superseded 2026-12-21 (A36):* a refresh token from before a logout, deletion or ban also gets 401.
- **Access tokens last 15 minutes**, so the frontend must rely on the existing refresh interceptor. Refresh tokens last 30 days.
- **`GET /api/auth/me`**: unchanged shape. Admins are now real `users` rows, so the stub response goes away.

**Removed** (callers must not use them):
- `/api/auth/send-otp`, `/api/auth/verify-otp`, `/api/auth/register/*`, `/api/auth/login`, `/api/auth/forgot-password`
- `/api/auth/admin/login`. Admins use OTP.
- `/api/admin/jobs/debug`
- All `/api/referrals/*` (referrals are cut).
- `/api/connections/admin` and `/api/connections/:id/approve|reject`. The `/api/admin/connections*` versions remain.

**Changed responses:**
- **`GET /api/jobs/:id`:** returns a job only if it is `open`, or the caller is its owner or an admin. It never includes `contact_phone` or `contact_email`.
- **`GET /api/public/employers/:id`:** returns public fields only. No phone, PAN, GST or document URLs.
- **`GET /api/public/workers/:id`** (employer only):
  - Allowed only if this employer has an application from that worker on one of *their* jobs with status `shortlisted` or `hired`, or an approved connection.
  - The phone is included only if contact is unlocked (an interview is scheduled or completed, or the connection is approved).
  - The response never includes Aadhaar data or private document references.
- **`GET /api/employers/workers/browse`:**
  - Filters on `verification_status = 'approved'`.
  - Returns only: `user_id`, `full_name`, `city`, `state`, `skills`, `experience_years`, `photo_url`, `bio`, `minimum_salary`, `joining_days`, `verification_status`.
  - Paginated; `limit` is capped at 50.
- **Admin document viewing:** new `GET /api/documents/signed-url?user_id=<id>&kind=<aadhaar_front|aadhaar_back|pan_card|gst_certificate|business_license|resume>`. Returns `{ url, expires_at }`, a link valid for 5 minutes. Only the owner or an admin may call it. For legacy plain URLs it returns the stored URL.
  - *Superseded 2026-12-21 (A36):* a non-owner needs an admin role with `verification.decide`, and each such view is audited.
- **Admin verification lists:** the document fields come back as stored (`cld:` refs or legacy URLs). The UI must call the signed-URL endpoint for `cld:` refs.

**Payments:**
- `POST /api/payments/create-order` accepts `{ pack_id }`, or `{ credits }` that exactly matches a pack, or `{ plan }`. Any client `amount` is ignored.
- `verify` is idempotent. A repeat call returns the same success response with `credits_added: 0`.
- There is no mock mode unless `NODE_ENV !== 'production'` **and** `PAYMENTS_MOCK=true`.

**Interviews:** `POST /api/interviews/schedule` spends a credit through `spend_credit`. If the insert fails, the credit is refunded. When credits run out it returns 402 `INSUFFICIENT_CREDITS`.

## 5. Frontend shared surface (S3 ↔ S4, and the landing page)

**S3 keeps stable:**
- `useAuthStore` with `user`, `token`, `refreshToken`, `isAuthenticated`, `loading`, `login(user, token, refreshToken?)`, `logout()`, `setUser`, `setToken`, `setLoading`.
- The persist key `'auth-storage'` and its `state.token` / `state.refreshToken` layout.
- `loadCurrentUser()` in `services/auth.ts`.
- S3 may remove `pendingPhone` and `pendingFirebaseToken`, which only S3 files use.

**S4 keeps stable:**
- The `api` and `API_BASE` exports in `services/api.ts`.
- `useAppStore` (`language`, `setLanguage`).
- `useTranslation(language)` from `utils/translations.ts`.
- `JOB_CATEGORIES` in `utils/constants.ts`.
- The props of `Button`, `Input`, `Card` and `CityAutocomplete`. Additions are allowed; removals and renames are not.

**Routes (S4 owns `App.tsx`):**
- Kept: `/auth/phone`, `/auth/role-select`, `/worker/signup`, `/employer/signup`, `/employer/verification-pending`, `/admin/login`.
- `/auth/login`, `/auth/forgot-password` and `/language` redirect to `/auth/phone`. S4 deletes `Login.tsx`, `ForgotPassword.tsx` and `LanguageSelection.tsx`.
- `ProtectedRoute` (S3) redirects to `/auth/phone?next=<encodeURIComponent(path + search)>`.

**Visual tokens:**
- S4 maps Tailwind `primary` to Tailwind's **blue** scale (`primary-600` = `#2563eb`), matching the landing page.
- S3 uses `primary-*`, `gray-*` and semantic colours (`red`, `green`, `amber`) only. No hardcoded violet or blue hex values.

**Strings:**
- S3 keeps auth strings in `src/features/auth/strings.ts` (EN + HI) and does not edit `translations.ts`.
- S4 owns `translations.ts`.

**Dependencies:**
- Both frontend streams may **add** devDependencies (for example vitest, @testing-library/*, @playwright/test). The supervisor resolves `package.json` conflicts.
- Only S4 removes dependencies.
- S3 adds no runtime dependencies.

## 6. Addenda (supervisor decisions made during Wave 1; these override anything above)

**A1. Credit packs endpoint (S1).** `GET /api/payments/packs` (public, no auth) returns `[{ id, credits, price, per_credit }]` from `CREDIT_PACKS`. It is the single source of pack pricing. S4 must not keep a hardcoded fallback copy: if the call fails, show an error state with a retry.

**A2. Paid plan purchase activates a subscription (S1 + S2).**
- *S2:* add `credit_transactions.plan text NULL`, `subscriptions.razorpay_order_id text UNIQUE NULL` and `subscriptions.started_at timestamptz`.
- *S2:* extend `apply_payment` so that when the transaction's `plan` is not null, it also activates the subscription in the same transaction. It sets the `subscriptions` row with the same `razorpay_order_id` from `pending` to `active` (`started_at = now()`, `expires_at = now() + interval '30 days'`), and sets any other `active` subscription of that employer to `expired`. Credits are still granted from `credit_transactions.credits`.
- *S1:* `POST /api/payments/create-order { plan }` inserts the `credit_transactions` row (with `plan`) **and** a `pending` `subscriptions` row carrying `razorpay_order_id`, the plan id, the price, `credits_per_month` and `max_active_jobs`.
- *S1:* `POST /api/subscriptions/subscribe` becomes **free plan only**. Paid plans use create-order and verify.
- *S1:* `GET /api/subscriptions/my` keeps its shape.
- The old `/payments/create-subscription` and `/payments/verify-subscription` never existed. The frontend must not call them.

**A3. Login return URL alias (S3).** The old landing page linked to `/auth/phone?redirect=/employer/browse-workers`, and those links are still shared. `/auth/phone` therefore accepts **both** `?next=` and `?redirect=`, with `next` winning if both are present. Both go through the same same-origin path validation.

**A4. City autocomplete fix (S4).** `CityAutocomplete` must call the cities endpoint through the shared `api` client (`/api/public/cities`). The current `${VITE_API_URL}/public/cities` misses `/api` and is broken in production. This changes behaviour only, not pixels. The landing screenshot guard must still pass.

**A5. Idempotent credit functions (S2 + S1).**
- S2 adds a partial unique index on `credit_ledger(reason, ref_id) WHERE ref_id IS NOT NULL`.
- `grant_credits`, `spend_credit` and `refund_credit` are idempotent per `(reason, ref_id)`. When a ledger row with that pair already exists, the function changes nothing and returns the current balance. It does not raise.
- S1 always passes a meaningful `ref_id`:

| Use | `ref_id` |
|---|---|
| Interview spend and refund | interview id |
| Subscription renewal | Razorpay payment or charge id |
| Free monthly grant | `<employer_id>:<YYYY-MM>` |
| Admin grant | admin_logs id |

- S1 does not pre-read the ledger; the database guarantees this.

**A6. `apply_payment` with a mismatched employer.** When `p_employer_id` is given and does not match the transaction's employer, it raises `PAYMENT_INVALID` (HTTP 400) and changes nothing. A missing order also raises `PAYMENT_INVALID`. An already-completed order returns 0.

**A7. Auth details (S1, S3, S4).**
- Refreshing a token for an inactive user returns 401 with `code: 'ACCOUNT_SUSPENDED'`.
- `/firebase-auth/refresh-token` has its own, looser per-IP rate-limit bucket, separate from verify and register.
  - *Superseded 2026-12-21 (A36):* it is counted per user, with a per-IP ceiling.
- `register/worker` also accepts an optional `address`.

**A8. Suspended-session handoff (S4 + S3).**
- *S4:* when a refresh in `services/api.ts` fails with `code: 'ACCOUNT_SUSPENDED'`, clear the session and go to `/auth/phone?reason=suspended`.
- *S3:* when `/auth/phone` sees `reason=suspended`, it shows the suspended-account message (EN and HI) above the phone form.

**A9. Token refresh goes through the store (S4, using S3's store).**
- `services/api.ts` reads tokens from `useAuthStore.getState()` and writes refreshed tokens with `useAuthStore.getState().setToken(access, refresh)`. It never writes `localStorage['auth-storage']` directly, because zustand would overwrite that with stale state.
- On a terminal refresh failure it calls `useAuthStore.getState().logout()`.
- S3 keeps `setToken` and `logout` stable (already in §5). `authStore` must not import `api.ts`, to avoid a cycle.

**A10. Font weights in Wave 1.** `index.html` is frozen (it affects the landing page), and Inter is loaded only up to weight 600. New UI uses at most `font-semibold` (600). Loading 700 and self-hosting fonts are deferred to Wave 2, behind a landing pixel check.

**A11. Consent capture (S2 + S1 + S3).** This is the DPDP consent record.
- *S2:* add these columns to `users`: `terms_accepted_at timestamptz`, `terms_version text`, `whatsapp_opt_in boolean NOT NULL DEFAULT false`, `whatsapp_opt_in_at timestamptz`.
- *S1:* `register/worker` and `register/employer` accept `terms_accepted` (must be `true`, else 400 `VALIDATION_ERROR`), `terms_version` (string) and `whatsapp_opt_in` (boolean, optional, default false). The server sets the timestamps with `now()`; client timestamps are never trusted.
- *S3:* send `terms_accepted: true`, `terms_version: '2026-12-draft'` and the user's `whatsapp_opt_in` choice.
- Re-consent for existing users is Wave 2.

**A12. Decisions from S2 milestone (b).** These finalize §1 and §2. Exact signatures are in `local-jobs-backend/db/CONTRACT_NOTES.md`.
- **`apply_payment`** completes an order whose status is `pending` **or `failed`** (a retry on the same Razorpay order can succeed after a failure). `completed` is terminal, so the function stays idempotent. It raises `PAYMENT_INVALID` for an unknown order, an employer mismatch, or a payment id already used on another order.
- **Never mark a transaction failed without proof.** *S1:* `/payments/verify` must NOT mark a transaction `failed` when the signature is bad; it rejects with 400 `PAYMENT_INVALID` and leaves the row alone. Only the signed webhook `payment.failed` may set `failed`, and only from `pending`.
- **`apply_to_job`** can also raise `NOT_FOUND` (404).
- **Canonical status sets are final:**

| Field | Values |
|---|---|
| `applications.status` | `pending`, `shortlisted`, `hired`, `rejected`, `withdrawn` |
| `jobs.status` | `draft` (legacy, see A31), `open`, `closed`, `filled`, `cancelled` (rejecting a job sets `cancelled`) |
| `reports.status` | `pending`, `investigating`, `reviewed`, `resolved`, `dismissed` |
| `scheduled_interviews.status` | `scheduled`, `completed`, `cancelled`, `no-show` |
| `credit_transactions.status` | `pending`, `completed`, `failed` (no `success`) |

  The frontend must not read or write any other value. The `ApplicationStatus` values `sent`, `viewed`, `call-received` and `selected` are dead. Interview UI that shows "upcoming" or "confirmed" maps to `scheduled`.
- **Notifications:** `metadata jsonb` is canonical. A `data` column exists only for compatibility. *S1* writes `metadata`; *S4* reads `metadata ?? data`.
- **Deleting users:** financial tables are `ON DELETE RESTRICT`. *S1:* admin "delete user" becomes a **soft delete** (`deleted_at = now()`, `is_active = false`) that blocks login and hides the user from every listing. Hard-delete and PII anonymization (the DPDP erasure workflow) are Wave 2.
- **Jobs:** `jobs.location` is NOT NULL. *S1:* default `location` to `city` when it's blank. `city` is required on job create.

**A13. Local emulator mode for end-to-end tests (S1 + S3).** Never active in production.
- *S1:* when `FIREBASE_AUTH_EMULATOR_HOST` is set **and** `NODE_ENV !== 'production'`, initialise firebase-admin with `{ projectId: FIREBASE_PROJECT_ID }` and no service account. The admin SDK then verifies emulator tokens. In production, setting that variable must make the server refuse to boot.
- *S3:* when `VITE_FIREBASE_AUTH_EMULATOR_HOST` is set (dev or test builds only, guarded by `import.meta.env.PROD === false`):
  - call `connectAuthEmulator(auth, 'http://' + host)`;
  - set `auth.settings.appVerificationDisabledForTesting = true`.

  This lets the supervisor's Playwright suite run the real OTP flow against the Firebase Auth emulator (demo project `demo-localjobs`), reading codes from the emulator REST API.

**A14. DATABASE PLATFORM: Railway PostgreSQL. No Supabase, now or ever. Owner decision; this supersedes every Supabase-specific statement in this file and the briefs.**

*Removed:*
- `@supabase/supabase-js` and any Supabase client or auth admin.
- `SUPABASE_*` env vars.
- The `supabase/` folder and Supabase CLI.
- Supabase roles (`anon`, `authenticated`, `service_role`).
- RLS deny-all.
- PostgREST embeds and FK-name hints (A12 item 9 is void).
- `supabase gen types` and `supabase migration repair`.

*Database:*
- Railway PostgreSQL **16**, connected with `DATABASE_URL` (Railway private network).
- `DATABASE_SSL=true|false` (false on the private network, true over the public proxy).
- Pool size from `DATABASE_POOL_MAX` (default 10).
- `statement_timeout` 10 s for app queries.

*Migrations (S2):*
- Location: `local-jobs-backend/db/migrations/YYYYMMDDHHMMSS_name.sql` in **dbmate** format (`-- migrate:up` / `-- migrate:down`), plus `db/seed.sql`, `db/tests/*.sql`, `db/ops/`, `db/README.md` and `db/CONTRACT_NOTES.md`.
- Run with `dbmate up` (Railway pre-deploy command).
- S2 owns `local-jobs-backend/db/**` and the single generated file `local-jobs-backend/src/platform/db/database.types.ts` (kysely-codegen output).
- In `local-jobs-backend/package.json`, S2 may add only the devDependencies `dbmate` and `kysely-codegen` and the scripts `db:migrate`, `db:new`, `db:types`, `db:test`. The supervisor reconciles `package.json`.

*Access (S1):*
- `pg` Pool + **Kysely**, in `src/platform/db/db.ts`, typed by `database.types.ts`.
- SQL functions are called with `` sql`select apply_payment(...)` ``.
- pg error mapping: `P0001` → the RAISE message is the error code (unchanged §1 semantics); `23505` → `CONFLICT`; `23503` and `23514` → `VALIDATION_ERROR`.

*Privileges:*
- The app connects as a least-privilege role `localjobs_app` (DML on tables, USAGE on sequences, EXECUTE on functions; no DDL). Migrations run as the owner role.
- `db/ops/create_app_role.sql` (S2) creates the role, and the owner runs it once.
- Functions `REVOKE EXECUTE … FROM PUBLIC` and `GRANT EXECUTE … TO localjobs_app`. The grant script is re-runnable after new migrations.

*Tests:* data-touching tests run on real PostgreSQL 16 via `@testcontainers/postgresql`, with dbmate migrations applied in global setup. During Wave 1, S1 points `DB_MIGRATIONS_DIR` at `/Users/mividevops/Desktop/D/job-portal-streams/s2-database/local-jobs-backend/db/migrations` (read-only); after integration it's in-tree. Fake DB clients are not allowed.

*Data move:* production data currently sits in the old Supabase Postgres.
- S2 writes `db/ops/MIGRATE_FROM_SUPABASE.md` plus a verification script, and rehearses it locally with Docker:
  1. a legacy-shaped source DB with sample rows;
  2. `pg_dump --data-only --schema=public`;
  3. apply the baseline to an empty PG 16;
  4. restore;
  5. `dbmate up` for the remaining migrations (normalization);
  6. row-count and invariant checks.
- The owner runs it for real during the cutover window.

**A15. DB URLs and value types.**
- `DATABASE_URL` is the least-privilege `localjobs_app` role and is used by the API and the worker.
- `MIGRATION_DATABASE_URL` is the owner role. It's used only by `npm run db:migrate` (Railway pre-deploy) and `db:types`. The app's runtime config must never require it.
- Locally both may be the same superuser URL.
- Types:
  - `DATE` is a `'YYYY-MM-DD'` string;
  - `NUMERIC` and `INT8` are numbers (parsers set in `platform/db`);
  - `timestamptz` stays a JS `Date` in code and is serialized to ISO 8601 by `JSON.stringify`. No custom parser for type 1184.

**A16. Unlocked phone and verify response (S1 + S4).**
- `GET /api/public/workers/:id` always returns `contact_unlocked: boolean` and `phone: string | null`. `phone` is non-null only when `contact_unlocked` is true, under the §4 unlock rule.
- `POST /api/payments/verify` returns `{ credits_added: number, plan: string | null }` for both pack orders and plan orders.
  - For a plan order, `credits_added` is the credits granted (`credit_transactions.credits`), and `plan` is the activated plan id.
  - A repeat call returns `{ credits_added: 0, plan: null }`.
  - Clients refetch `/subscriptions/my` and the credit balance afterwards.

**A17. Profile completion and fields (W2-E1).**
- `GET /api/workers/profile` and `GET /api/employers/profile` add `completion: { percent: number, missing: string[] }`.
  - `missing` is in "ask next" order. The keys are listed in `domain/profile-completion.ts`.
  - The server computes it; clients only display it.
- `PUT` on the same paths saves any subset of fields and answers `{ message, completion }`.
- **New worker fields:**
  - `experience_band`: `fresher`, `under_1`, `1_3`, `3_5` or `5_plus`. The server keeps `experience_years` in step. PUT no longer accepts `experience_years`; signup still does.
  - `shift`: `day`, `night` or `any`.
  - `languages`: ISO 639-1 codes from the allow-list.
  - `locality`: at most 100 characters.
  - `voice_intro_url`: public media, like `photo_url`.
- **New employer field:** `locality`.
- **Voice intro:** `POST /api/workers/voice-intro` takes multipart `audio`: WebM, Ogg or MP4, at most 1 MB, with the signature checked. `DELETE` on the same path unlinks it.
- **Re-verification:** changing GSTIN or PAN after approval moves the employer back to `pending` (W2-D rule, unchanged).

**A18. Job publishing notifications (W2-E3).**
- A job that becomes `open` queues `job_alert_instant` for matching `instant` subscribers, inside the same transaction. This covers admin approval, auto-publish and reopen.
  - *Superseded 2026-12-21 (A37):* the transaction queues one `job_published` background task; the worker queues the alerts.
  - At most one alert per (worker, job).
  - At most 5 alerts per worker per IST day. The daily digest carries the rest.
- Admin approve and reject queue `job_approved` and `job_rejected` for the employer, in the decision's transaction.
  - *Superseded by A31 (2026-12-20):* jobs go live at once, so `job_approved` is sent only when a legacy `draft` is published. "Mark as checked" on a live job notifies nobody. Reject still queues `job_rejected`.
- Account erasure also deletes the person's Cloudinary folder (`job-platform/{workers,employers}/<id>/`) and their Firebase Auth user. Progress is on `users.erasure_*`.

**A19. Strings (W2-E2).**
- A feature's copy lives in `strings.en.ts` and `strings.hi.ts` next to its code, each `export default { namespace: {...} }`. There is no registration step: the dictionaries collect the files by glob.
- Each language is its own chunk, and `useTranslation` suspends until it has loaded.
- Namespaces are unique, and every literal `t('ns.key')` must exist in both languages. Both rules are enforced by tests.
- The only copy outside the registry is `app/CrashScreen.tsx`, which must render when the registry itself failed.

**A20. Message language, credits per worker, lifecycle status (found in the end-to-end walk-through).**
- **Message language.**
  - `users.language` (`en` or `hi`, NOT NULL) is the language of every message: WhatsApp, push, SMS and the inbox.
  - `PUT /api/account/language { language }` saves it. Any role may call it.
  - The app calls it after sign-in and on every language switch (`app/useLanguageSync`).
- **One credit covers one worker.**
  - Scheduling an interview with a worker this employer already unlocked (`contact_unlocks`) spends nothing.
  - With no spend on the ledger, cancelling it or reporting a no-show refunds nothing.
  - The scheduler says "Free" in that case.
- **Lifecycle status.**
  - Booking an interview moves a `pending` application to `shortlisted`.
  - The final hire confirmation marks that application's still-`scheduled` interviews `completed`, with no refund.
- **Interpolation.** Every `t('key')` whose text has a `{placeholder}` must pass values. A test enforces this, so `{name}` can never reach the screen.

**A21. Edge-case QA fixes: money, permissions, closed applications (QA-EMPLOYER, QA-WORKER, QA-ADMIN).**
- **Booking an interview unlocks the contact.** This supersedes the interview part of A20.
  - `POST /api/interviews/schedule` calls `unlock_contact()` in the booking's transaction. The ledger reason is `contact_unlock`, the ref is `employer:worker`, and the call raises `INSUFFICIENT_CREDITS` or `RATE_LIMITED`.
  - The credit buys the contact for good: every later booking or unlock of that worker is free, and cancelling refunds nothing.
  - A no-show refunds the unlock credit once per (employer, worker), inside the window (0–48 h after the slot) and the 2-a-month cap. *Superseded (2026-12-20) by A30: the function is now `report_no_show`, the no-show is always recorded, a skipped refund is reported as `refund_skipped`, and `NO_SHOW_LIMIT` is no longer raised.*
  - Interviews paid the pre-A21 way (`interview_spend`) keep their own cancel and no-show refund.
  - Migration `20261220090000_no_show_refund_per_worker`.
- **One checkout per product.**
  - `POST /api/payments/create-order` holds a per-employer advisory lock.
  - For the same pack or plan, a `pending` order created in the last 10 minutes is returned again with the same `orderId`, and no second gateway order is made. A double tap, a retry or a second tab cannot create two orders.
- **Queue decisions need the queue's permission.** `POST /api/admin/queues/:queue/decisions` checks:
  - `verification.decide` for `employer_verification` and `worker_id_check`;
  - `jobs.moderate` for `flagged_jobs`;
  - `reports.handle` for `reports`.

  Viewing still needs `queues.view`.
- **Closed applications.**
  - `applications.closed_reason` is one of `job_filled`, `job_removed` or `employer_removed`, alongside status `rejected`. *Extended (2026-12-20): `job_closed` (A22 follow-up, `20261220200000`) and `admin_removed` (A32). The full set is in A30.*
  - It marks an application the system closed: the job filled, was taken down, or its employer was removed.
  - `applications/service.closeOpenApplications(trx, jobId, jobTitle, reason)` is the single path:
    - it closes `pending` and `shortlisted` applications, offers included;
    - it cancels their scheduled interviews with no refund;
    - it queues `application_closed` (WhatsApp `lj_application_closed`) to each worker.
  - Migration `20261220090100_application_closed_reason`.

**A22. Applications, hiring and interviews (QA fix lane Q1).**
- `GET /api/workers/jobs/:id/is-applied` answers `{ applied: boolean, status: ApplicationStatus | null }`. `applied` is false for `withdrawn`; the old `isApplied` is gone.
- `POST /api/workers/jobs/:id/apply` on a withdrawn application revives the same row as `pending` (new `applied_at`, daily limit applies, the employer gets `application_received` again). `cover_letter` is at most 500 characters. A job whose employer is banned, removed or `rejected` answers `JOB_NOT_OPEN`.
- `apply_to_job` locks the application, then the job `FOR NO KEY UPDATE`, so concurrent applies queue instead of deadlocking. A 40P01 or 40001 that still escapes answers 503 `TRY_AGAIN`.
- New error codes: `JOB_FILLED` (409, on a hire confirmation for a filled or closed job, or an application closed because it filled), `ALREADY_HIRED` (409, withdrawing a hired application), `APPLICATION_WITHDRAWN` (409, an employer changing a withdrawn application), `TRY_AGAIN` (503).
- Withdrawing cancels the application's scheduled interviews with no refund and queues `application_withdrawn` to the employer. The employer's applicant list keeps withdrawn applications (read-only); rejected ones stay hidden.
- The final hire that fills a job calls `closeOpenApplications(..., 'job_filled')` in the same transaction. `GET /api/workers/applications` returns `closed_reason`.
  - *Superseded, 2026-12-21 (A38):* that list, and the employer's applicant list, are paged, and neither returns `interview_scheduled_at` or `interview_location` any more.
- `expire-hire-offers` (daily): an employer hire confirmation the worker left unanswered for 7 days is cleared and the employer gets `hire_offer_lapsed`.
- Employer status changes use the catalog: `rejected` queues `application_rejected` (with the optional note); `notify()` is no longer called from applications.
- `POST /api/interviews/schedule`: `scheduled_at` at most 90 days ahead. Saving a job that is not open answers 409 `JOB_NOT_OPEN`. `GET /api/jobs/:id` for a non-open, non-draft job is served to a worker who saved it or applied to it.
- Migration `20261220100000_apply_and_hire_fixes`. Templates `application_rejected`, `application_withdrawn`, `hire_offer_lapsed` (WhatsApp `lj_*` of the same names).


**A23. Admin console, moderation, reports and reviews (QA fix lane Q2).**
- **Queue decisions.** *Jobs no longer wait in `draft` (A31, 2026-12-20): "Jobs to check" lists live jobs with moderation reasons, and "Approve" there is "Mark as checked".* These follow A21. A support role can view every queue but decide only reports.
  - `GET /api/admin/me` answers any admin with `{ role, permissions }`. An admin with no role row gets `{ role: null, permissions: [] }`, and the console shows "access not set up".
- **Job reject.**
  - `PUT /api/admin/jobs/:id/reject` takes `{ reason_code, note? }`. Codes come from `domain/rejection-reasons.ts`: `docs_unclear`, `details_mismatch`, `looks_like_scam`, `asks_for_money`, `duplicate`, `policy_violation`.
  - It works from `draft` and `open`. *Superseded (2026-12-20) by A31: approve on a live flagged job is "Mark as checked" (clears the flags, publishes nothing); on a legacy `draft` it still publishes.*
  - A rejected job is `cancelled` with `rejection_reason` (the code), `rejection_note` and `rejected_at`, and its waiting applications close as `job_removed`.
- **Report resolution.**
  - It can carry `action: 'take_down_job'`, which also needs `jobs.moderate`. The reporter gets `report_resolved`.
  - `resolved` and `dismissed` are final (409).
  - `POST /api/reports` answers a repeat open report from the same reporter with 200 and `already_reported: true`, allows 10 a day per user (429), and needs a description of at least 10 characters when one is given.
- **Employer standing.**
  - Jobs of an employer who is banned, deleted or `rejected` are hidden at query time from the feed, search, recommendations, job detail and public lists. An unban restores them.
  - Approving such a job answers 409 `EMPLOYER_NOT_IN_GOOD_STANDING`. A bulk approve lists such jobs under `blocked`.
- **Hold reasons.** `jobs.moderation_reasons` holds the codes `risky_phrase`, `new_employer` and `edited_after_approval`. `moderation_phrases` holds the matched wording.
  - Both are set on create, on a wording edit (the job stays live, A31, and its reasons are re-judged), and on jobs made from a template.
  - They are returned to the employer and shown in "Jobs to check".
- **Verification rejection.**
  - It stores `rejection_code` plus the free-text `rejection_reason` on the profile.
  - `account_rejected` and `job_rejected` render the code in the user's language.
  - `POST /api/verification/resubmit` sends a rejected profile back for review. A reject needs a reason, and `pending` is not a target status.
- **Reviews.**
  - The employer rating excludes hidden reviews and is recomputed on insert, hide/show and delete.
  - `GET /api/admin/reviews` (paginated, `hidden` filter, `reviews.moderate`) backs the console Reviews page.
- **User search.**
  - It escapes `% _ \`, matches phone digits anywhere after stripping `+91`, `91`, `0`, spaces and dashes, and needs at least 2 characters.
  - Deleted users appear only with `include_deleted`.
- **Audit.** Single actions, bans and deletes record `details` (reason, from and to). A no-op writes no row.
- Migration `20261220110000_admin_moderation`. Template `report_resolved` (WhatsApp `lj_report_resolved`).

**A24. Employer posting and profile (QA fix lane Q3).**
- **Editing a job.**
  - `PUT /api/employers/jobs/:id` answers `{ message, status, moderation_reasons }`.
  - It validates the merged row: a one-sided pay or age change is judged against the stored other side.
  - A `closed`, `filled` or `cancelled` job is not editable (409).
  - The app edits through `/employer/jobs/:jobId/edit`.
- **Bounds.**
  - Pay is ₹1–₹10,00,000, and `min_age <= max_age`. The same bounds apply to templates.
  - GSTIN, when given, must match `^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`.
- **Plan limit.**
  - `PLAN_LIMIT` (403) carries `details: { limit }`: `AppError` and the error body gained an optional `details` object for values a message needs.
  - `job_slot_limit(employer)` is the effective limit `assert_job_slot` enforces.
- **Place of supply.** The employer's `state` follows their city through a trigger on insert and city change, with existing rows backfilled.
- Migrations `20261220120000_employer_state_from_city` and `20261220120100_job_slot_limit`.

**A25. Accounts, sessions, errors and language (QA fix lane Q4).**
- **Deletion and restore.**
  - `users.deleted_by` is `self` or `admin`; NULL on old rows counts as `admin`.
  - Signing in or registering with the phone of a self-deleted account still inside its 30-day grace restores it. The auth results carry `accountRestored: boolean`.
  - An admin-removed account answers 403 `ACCOUNT_DELETED`.
  - Removing an employer (by an admin at once, or at erasure after the grace period) cancels their open and draft jobs and closes those jobs' waiting applications as `employer_removed`.
- **Suspended accounts.** A banned account answers 403 `ACCOUNT_SUSPENDED` at sign-in and on any call from an open session. The app shows a full-screen suspended view with the support contact (`VITE_SUPPORT_PHONE`, `VITE_SUPPORT_EMAIL`) and Log out.
- **Errors and offline.**
  - The api client fails at once with `OfflineError` (code `OFFLINE`) when the device is offline. Mutations default to `networkMode: 'always'`.
  - `shared/lib/errorToast.ts` `showApiError` is the one way to toast a failure, deduped by code.
  - The `MutationCache` safety net toasts a failed mutation that no handler reported. A handler reports by calling `apiErrorMessage`, `getApiErrorCode` or `markErrorTold`, and `meta: { silent: true }` opts out. Screens that show every failure inline use one of these.
- **Language.** A signed-in language switch sits on the account page, the worker dashboard, the employer profile and the admin nav.
- **Formatting.** Job types render through `jobTypeLabel()`. Hindi times use day periods ("शाम 6:30") in the app and in notification text.
- **Session expiry.** An expired session on an `/admin` route goes to `/admin/login?next=…`.
- Migration `20261220130000_users_deleted_by`.

**A26. Payments switch: admin-controlled monetisation (launch lane P).**
- **Settings.**
  - `billing_settings` is a singleton (id 1) holding `employer_payments_enabled`, `worker_payments_enabled` and `free_active_job_limit` (1–100), plus `updated_at` and `updated_by`.
  - The launch state is free: both switches off, limit 10.
  - SQL `employer_payments_enabled()` reads it. A missing row means employers pay, because charging is the integrity-safe fallback.
  - The worker switch is reserved: stored, shown and audited, and gating nothing until a paid worker feature exists.
- **Free mode is enforced in SQL.**
  - **Unlocks.** While employer payments are off, `unlock_contact()` records the unlock with `contact_unlocks.paid = false` and spends nothing. Interview booking (A21) goes through it, so it is free too.
    - The 50-a-day cap stays.
    - A free unlock stays unlocked after payments go on.
    - A no-show refunds only ledger-backed unlocks, so a free one refunds nothing (`refund_skipped: 'nothing_paid'`, A30).
  - **Job slots.** `job_slot_limit()` is `greatest(plan limit, free_active_job_limit)`. `PLAN_LIMIT` carries `details: { limit, free }`.
  - **Free credits.** The monthly free-credit job and the free-plan activation grant nothing while payments are off.
- **Checkout.** While employer payments are off:
  - `create-order` and the paid-plan subscribe answer 409 `PAYMENTS_DISABLED`;
  - `verify`, the webhook and invoices keep working, so an order started before the switch still settles.
- **Turning payments on.** In production this answers 409 `PAYMENTS_NOT_CONFIGURED` unless `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` are all set. The server boots without them: they are all or none (A28).
- **Status.** `GET /api/billing/status` is public, with `Cache-Control: public, max-age=30`, and returns `{ employer_payments, worker_payments, free_active_job_limit }`.
  - The app reads it only through `useBillingStatus()`. With no cached value it renders the paid UI; the server stays authoritative.
  - *Superseded 2026-12-21 (A39):* with no answer yet the status is unknown, and the app shows neither paid nor free wording.
- **Admin.** `GET` and `PUT /api/admin/billing` need the permission `billing.manage` (super_admin only).
  - `GET` returns the settings, `readiness` (keys, webhook secret, mock), `impact` (employers, with zero credits, active paid subscriptions) and who changed it last.
  - `PUT` writes one audit row per changed field (`billing_<field>`, from and to). A no-op writes nothing.
  - The console page is `/admin/billing`.
- Migration `20261220140000_billing_settings`.

**A27. Matching, invites and match alerts (launch lane M).**
- One score, in SQL: `match_score(job, worker)` returns `(score 0-100, reasons jsonb)`. Weights: skills 35, job type 15, distance 20, pay 15, experience 10, freshness 5. 70+ is a `good` match, 50-69 `close`, and nothing below 50 is suggested. `recommend_jobs(worker, limit, offset)` and `recommend_workers(job, limit, offset)` both rank with it and never return banned or deleted users, rejected profiles, employers out of good standing, non-open jobs, workers who applied (a withdrawn application does not count), or workers with neither skills nor preferred job types. The legacy boost columns play no part.
- `reasons` are stable codes: `skills {matched, near, of}`, `job_type` same|similar|different|unknown, `distance_km`, `preferred_location`, `same_city`, `pay` fits|close|low|unknown, `experience` meets|close|low, `new`. The app words them in EN and HI.
- `GET /api/workers/jobs/recommended` rows add `match_tier`, `match_reasons` and `invited_at` (null when not invited). `GET /api/jobs/:jobId` adds `invited_at` for a worker viewer.
- `GET /api/employers/jobs/:jobId/suggested-workers?page&limit`: owner only, open jobs only (409 `JOB_NOT_OPEN`), public profile fields plus `score`, `tier`, `reasons`, `distance_km`, `invited_at`, `unlocked`; never a phone number.
- `POST /api/employers/jobs/:jobId/invites { worker_id }` -> `{ invited, already }`. One invite per (job, worker); a repeat is a 200 no-op. At most 20 new invites per employer per IST day (429 `RATE_LIMITED`). 409 `ALREADY_APPLIED` when the worker applied, 409 `JOB_NOT_OPEN` when the job is closed, and 409 `WORKER_EXCLUDED` ("This worker can't be invited to this job.") when an admin hid the worker from this job's suggestions (A30). The first invite queues `job_invite` (WhatsApp `lj_job_invite`) in the same transaction. `GET /api/workers/invites` lists the worker's open, unapplied invites.
- Publishing a job (the A18 path) also queues `job_alert_instant` to the top 20 workers scoring 70+ who have no alert preferences row, within the same per-(worker, job) dedupe and the 5-a-day cap. Workers with a preferences row are served by their own subscription (instant filters, digests) or are off.
  - *Superseded 2026-12-21 (A37):* queued by the worker's `job_published` task, not in the publishing transaction.
- Migrations `20261220150000_match_score_and_recommend`, `20261220150100_job_invites`.

**A28. Railway deployment and the custom domain (launch lane R).**
- **Topology.** The Railway project holds the PostgreSQL plugin and three services from this repo:
  - `api`: `local-jobs-backend/railway.json`, which runs `db:migrate` before deploy;
  - `worker`: `railway.worker.json`;
  - `web`: `local-jobs-platform`, Dockerfile plus Caddy.
  - *Superseded 2026-12-21 (wave 4, lane D, `_reports/WAVE4-D.md`):* one `app` service built from the repo-root `Dockerfile` and `railway.json` runs the site, the API and the worker in one process (`RUN_WORKER`, default on), next to `postgres`.
- **Domains.**
  - `web` serves the apex `<domain>`. Caddy redirects `www.<domain>` to it with a 308, from the runtime variable `SITE_HOST`.
  - `api` serves `api.<domain>`.
  - *Superseded 2026-12-21 (lane D):* `app` serves `<domain>` and redirects `www.<domain>` (from `SITE_HOST`); the API is same-origin under `/api`. There is no `api.<domain>` except during the move from three services (DEPLOY.md).
  - The app is built for the domain root (`VITE_BASE_PATH` defaults to `/`).
- **No hardcoded domains.** In production the backend requires https `FRONTEND_URL` and `CORS_ORIGINS`, with no defaults, and fails at boot without them. Every absolute link comes from `FRONTEND_URL`.
  - *Superseded 2026-12-21 (lane D):* production requires a bare-domain `SITE_HOST`; `FRONTEND_URL` defaults to `https://<SITE_HOST>` and `CORS_ORIGINS` is optional.
- **Razorpay keys are optional at boot.** They are all three or none. A21 and A26 make the admin switch the gate.
- **Build-time site URL.**
  - The web build requires `VITE_SITE_URL`.
  - `build/siteMeta.ts` writes it into the `index.html` head (canonical, hreflang, Open Graph, JSON-LD) and generates `sitemap.xml` and `robots.txt`.
  - The Dockerfile declares every `VITE_*` build argument, because Railway passes only the ones a Dockerfile declares.
- **Behind the proxy.** `trust proxy` is one hop, so the rate limits see the client IP, and `/health` stays cheap and outside the global limit.
- **Smoke test.** `scripts/smoke-prod.sh <site-url> <api-url>` checks health, CORS, headers and CSP, a deep link, asset caching, robots and sitemap, and billing status after every deploy, using curl only. It exits non-zero on any failure.
- **Public legal pages.** `/terms`, `/privacy`, `/refund-policy`, `/grievance` and `/contact` are public, linked from each other and from Account. This is what Razorpay's website review needs once the owner's placeholders are filled.


---

## Wave 3 consolidation (2026-12-20)

A29 to A35 gather the wave 3 rules by topic. Each was checked against the routes, error codes and migrations in the tree, not against the lane reports. Where a rule replaces an earlier section, that section carries a "superseded" line.

**A29. Money and unlocks.**
- **Job limit.** `GET /api/admin/billing` also returns `base_job_limit` (3, `VERIFIED_JOB_LIMIT`): the active-job limit a verified employer has with no plan. The free limit (A26) only matters above it, because `job_slot_limit()` is `greatest(...)`.
- **Employer standing at posting.** `POST /api/employers/jobs`, `POST /api/employers/templates/:id/create-job` and the reopen route answer 403 `EMPLOYER_NOT_IN_GOOD_STANDING` for an employer whose verification is `rejected`. This is checked before `PLAN_LIMIT`. Banned and removed employers are stopped at auth. A paused employer (A33) gets 403 `POSTING_SUSPENDED` instead.
- **`PLAN_LIMIT`.** When `details.free` is true, the message names the limit and says to close a job, with no upgrade wording.
- **Unlocks while employer payments are off.** `unlock_contact(employer, worker, application, daily_limit, unlinked_daily_limit)` enforces:
  - a *linked* unlock (an application of that worker to one of the employer's jobs, not `withdrawn`) is allowed within 50 a day;
  - an *unlinked* unlock needs the employer's `verification_status = 'approved'` (403 `VERIFICATION_REQUIRED`) and at most 10 a day per employer (429 `RATE_LIMITED`, `LIMITS.UNLOCKS_UNLINKED_PER_DAY`);
  - paid mode is unchanged, and an existing pair keeps its access (A21).
- **Revoked contacts.** `unlock_contact()` raises 403 `CONTACT_REVOKED` for a pair an admin revoked (A33). It cannot be re-bought, and booking an interview does not bring it back.
- **Checkout.**
  - `POST /api/payments/create-order` answers 409 `CHECKOUT_IN_PROGRESS` when the employer's order lock is held. It never waits for it. This refines the lock in A21.
  - Razorpay calls time out after 10 s (503).
  - The database pool waits at most 5 s for a connection, and the server drops sessions idle in a transaction after 15 s.
- **Error codes added in wave 3 and their status:** `VERIFICATION_REQUIRED` 403, `CHECKOUT_IN_PROGRESS` 409, `POSTING_SUSPENDED` 403, `CONTACT_REVOKED` 403.
- Migrations `20261220180000_unlock_free_mode_rules`, `20261220230000_admin_user_controls` (revocation).

**A30. Hiring, interviews and matching.**
- **Booking an interview.** `POST /api/interviews/schedule` works only for a `pending` or `shortlisted` application. A `withdrawn` one answers 409 `APPLICATION_WITHDRAWN`, any other closed state 409 `NOT_HIREABLE`. One `scheduled` interview per application at a time: 409 `INTERVIEW_ALREADY_SCHEDULED`, enforced by a partial unique index. A completed, cancelled or no-show interview frees the application. Migration `20261220180300` cancelled duplicates that already existed and logged each one in `migration_audit.normalized_values`.
- **No-show.** `POST /api/interviews/:id/no-show` calls SQL `report_no_show(interview, employer)`.
  - It always records the no-show inside the window, 0–48 h after the slot (409 `NO_SHOW_WINDOW` outside it), and returns `{ refunded: boolean, refund_skipped: null | 'monthly_limit' | 'nothing_paid' | 'already_refunded' }`.
  - The credit comes back once per (employer, worker), within 2 refunds a month, for ledger-backed unlocks and interviews paid the old way.
  - **Supersedes `mark_no_show` (A21, A26).** `NO_SHOW_LIMIT` is no longer raised. It stays in the error list only so old clients still compile.
  - Migration `20261220180100_no_show_refund_skipped`.
- **Offers that lapse.** Confirming a hire offer older than 7 days answers 409 `OFFER_LAPSED`. The confirmation is cleared and the employer gets `hire_offer_lapsed`. `confirm_hire()` returns the outcome `lapsed`, and the HTTP layer raises the error after the commit. Migration `20261220190000`.
- **Closed applications.** `applications.closed_reason` is one of `job_filled`, `job_removed`, `employer_removed`, `job_closed`, `admin_removed` (the CHECK constraint holds exactly these).
  - When an employer closes an *open* job, its `pending` and `shortlisted` applications become `rejected` with `job_closed`, and each worker is told (`application_closed`).
  - Reopening the job returns exactly those rows to `pending` with `closed_reason = null`.
  - `admin_removed` is set by an admin closing one application (A32).
  - Migrations `20261220200000`, `20261220220000`.
- **Matching.**
  - `GET /api/workers/jobs/recommended` takes the public-feed filters (the same names and validation as `GET /api/public/jobs`) plus `page` and `limit`. The filters narrow within the match tier (score 50 or more, jobs already applied to excluded). The row shape is unchanged (A27).
  - The score is capped at 69, so never "good", when the job is in another city with no known distance and no preferred location, or when the job type differs and no skill matches. Migration `20261220200100`.
  - `recommend_workers` scores at most `recommend_workers_candidate_cap()` (1000) candidates. Eligibility is applied before the cap, and the order is same city or preferred location first, then distance, then the most recently updated profile, then `user_id`. `total` counts matches among those candidates. Migration `20261220210000`.
  - `GET /api/workers/invites` rows carry `employer: { business_name, ... }`, like the job endpoints. The flat `employer_*` fields are gone.
- **Invites and admin exclusions.** `send_job_invite` refuses a worker an admin hid from the job (`job_match_exclusions`, A32) with 409 `WORKER_EXCLUDED`: "This worker can't be invited to this job." (Hindi in the app: "इस कामगार को इस नौकरी के लिए नहीं बुलाया जा सकता।"). An invite sent before the exclusion stays a 200 no-op. The check comes after the job is found and open, and before `ALREADY_APPLIED`. Migration `20261220240000_invite_respects_exclusions`.
- **Worker skills.** At most 3 (`LIMITS.WORKER_SKILLS_MAX`). The API refuses only a change that grows a list past 3 (400). Keeping or shrinking a longer legacy list is allowed.
- **Accounts and applications.** A self-deleted account can be restored inside its 30 days (A25), but a ban survives it: `users.banned_at` is set by a ban, and signing in answers 403 `ACCOUNT_SUSPENDED` while it is set. An admin may ban or remove a self-deleted, not yet anonymised account; removal sets `deleted_by = 'admin'`, which is final. Migration `20261220180200_users_banned_at`.
- **Moderation wording.** `risky_phrase` also comes from pattern rules: a payment channel with a pay or send verb, an amount with a give verb, money followed by "tabhi job milegi", named fees and charges, and an advance with an amount. `moderation_phrases` stores the matched text lower-cased with single spaces and "₹" written as "rs". Wage wording (salary, per month, "milega") never matches.

**A31. Moderation without waiting (post-moderation).**
- **Every job goes live at once.** A new job, a job from a template and an edit are `open` straight away, with `approved_at` set. Nothing waits for an admin. Nothing creates `draft` any more; `draft` remains a legal value so jobs that were waiting before the change still work.
  - Moderation still judges the wording and the employer. `jobs.moderation_reasons` (`risky_phrase`, `new_employer`, `edited_after_approval`) and `moderation_phrases` are stored on the live job.
  - `POST /api/employers/jobs` and `PUT /api/employers/jobs/:id` answer `status: 'open'` with `moderation_reasons`. The employer's message says the job is live and, for `risky_phrase`, that the team will check it.
  - A wording edit keeps the job `open`. Its reasons are re-judged, and a risky edit adds `edited_after_approval`.
  - The plan slot and the employer's standing are checked as before (`PLAN_LIMIT`, A29).
- **Jobs to check** (`flagged_jobs`) is every non-deleted job that is a legacy `draft`, or `open` with a non-empty `moderation_reasons`. Risky wording comes first, then the oldest. Rows carry `status`. A partial index, `idx_jobs_flagged_queue`, serves the page and its count (A35).
- **"Approve" is "Mark as checked".** This supersedes the A23 wording.
  - On a live flagged job it clears the reasons and phrases, sets `approved_by`, and writes an `approve_job` audit row `{ from: 'open', to: 'open', checked: true, held_for }`. Nobody is notified and no alerts go out again.
  - On a legacy `draft` it still publishes the job, queues `job_approved`, and fires the A18 alerts. For an employer who is banned, removed or rejected it answers 409 `EMPLOYER_NOT_IN_GOOD_STANDING` (bulk: listed under `blocked`).
  - Reject (`PUT /api/admin/jobs/:id/reject { reason_code, note? }`) works from `draft` and `open`, as A23 says.
- Editing is allowed for `draft` and `open` jobs only. `closed`, `filled` and `cancelled` answer 409 (A24).

**A32. Admin full control, part 1: Job 360.**
- **Page.** `GET /api/admin/jobs/:jobId/360` (`jobs.moderate`) returns `{ job, history, applications, interviews, invites, matches: { suggested, hidden }, reports }`. It shows worker names and no phone numbers. The console route is `/admin/jobs/:jobId`, linked from All jobs, Jobs to check, reports and user pages.
- **Actions.** All need `jobs.moderate` (support gets 403). Each writes one audit row on the job (`target_type: 'job'`), none for a no-op.
  - `PUT /api/admin/jobs/:jobId/close { reason_code, note? }`.
  - `PUT /api/admin/jobs/:jobId/fill`, `.../reopen`, `.../restore { note? }`.
  - `PUT /api/admin/jobs/:jobId/edit { title?, description?, salary_min?, salary_max?, contact_phone?, contact_email?, contact_person?, reason }`. The audit row carries `changes: { field: { from, to } }`.
  - `PUT /api/admin/applications/:applicationId/close { reason_code, note? }` makes the application `rejected` with `closed_reason = 'admin_removed'` and cancels its open interviews. `PUT .../reopen { note? }` undoes it.
  - `PUT /api/admin/interviews/:interviewId/cancel { reason_code, note? }`, with no refund.
  - `DELETE /api/admin/invites/:inviteId { reason_code, note? }`.
  - `PUT /api/admin/jobs/:jobId/matches/exclude { worker_id, reason_code, note? }` and `DELETE /api/admin/jobs/:jobId/matches/:workerId`.
- **Reopen and restore** need the employer in good standing (409 `EMPLOYER_NOT_IN_GOOD_STANDING`). They take no plan slot, and they revive applications closed as `job_removed` or `job_closed`. Restore works only on a job an admin took down (`rejected_at` is set); a job the employer cancelled answers 409.
- **Exclusions.** `job_match_exclusions(job_id, worker_id, excluded_by, reason_code, note, created_at)`. `recommend_workers` skips an excluded worker before the candidate cap, and the employer cannot invite them (A30).
- **Notifications.** `job_admin_update` (`lj_job_admin_update`, to the employer), `interview_cancelled_by_admin` (`lj_interview_cancelled_admin`, to both people), `application_reopened` (`lj_application_reopened`, to the worker). `application_closed` has an `admin_removed` wording.
- Migration `20261220220000_admin_job_360`.

**A33. Admin full control, part 2: User 360.**
- **Page.** `GET /api/admin/users/:userId/360` (`users.view`) returns the whole profile, media references, verification history, account facts, jobs or applications, interviews, invites, unlocks (both names, `paid`, `revoked_at`), reviews written and received (hidden included), reports with names, admin notes and the audit trail. `sign_in` is `{ state, restore_until }`, where `state` is `active`, `banned`, `grace`, `removed_by_admin` or `erased`. The console route is `/admin/users/:userId`.
- **Actions.** Each writes an `admin_logs` row (`details`: from, to, reason code, reason) in the same transaction and queues a catalog notice where the table says so. A repeat writes no row and sends no notice.

| Route | Permission | Effect |
|---|---|---|
| `POST /api/admin/users/:userId/restore` | `users.delete` | Restores a self-deleted account inside its 30 days. 409 for an admin removal, an erased or a lapsed account. No notice. |
| `PUT /api/admin/users/:userId/verification/reset` | `verification.decide` | Profile back to `pending`; `verification_reset`. Body needs a reason code or a note. |
| `DELETE /api/admin/users/:userId/media/:kind` | `users.ban` | Unlinks one file reference (the asset stays at the provider until erasure); `media_removed`. Kinds: `photo`, `logo`, `voice_intro`, `resume`, `aadhaar_front`, `aadhaar_back`, `gst_certificate`, `business_license`, `pan_card`, `visiting_card`. |
| `PUT /api/admin/users/:userId/posting/suspend` and `.../restore` | `users.ban` | Sets or clears `employer_profiles.posting_suspended_at`; `posting_suspended`, `posting_restored`. |
| `PUT /api/admin/users/:userId/unlocks/:unlockId/revoke` and `.../reinstate` | `users.ban`; also `billing.manage` when `refund_credit: true` | Sets or clears `contact_unlocks.revoked_at/by`; `contact_revoked` on revoke. |
| `POST /api/admin/users/:userId/notes` | `users.view` | Adds an admin-only note, audited with its text. Notes are erased at anonymisation. Allowed for support on purpose. |
| `PUT /api/admin/reviews/:reviewId/hide` | `reviews.moderate` | Takes an optional `{ reason }`, kept in the audit row. `.../show` is unchanged. |

- **Pausing posting.** `employer_in_good_standing()` is also false while `posting_suspended_at` is set, so the employer's jobs disappear from every worker read. Creating or reopening a job answers 403 `POSTING_SUSPENDED`. Unpausing brings the jobs back.
- **Revoking a contact.** Phone access is denied by every path (the unlock list and detail, interview detail, suggestions' `unlocked`, the legacy connection path), and `unlock_contact()` raises `CONTACT_REVOKED` (A29). A live interview is not cancelled; Job 360 does that. A reinstate is refused after a refund.
- **Refund.** `refund_credit(employer, 'admin_refund', unlock_id)` runs once per unlock. It answers 409 for a free unlock, an unlock with no ledger spend, and one already refunded (a no-show refund counts).
- **Bans.** Ban and unban notify nobody (the banned person sees the suspended screen). The ban reason is optional in the API, and the dialog still asks for it.
- **Notifications.** Five new templates, each with EN and HI text: `posting_suspended`, `posting_restored`, `contact_revoked`, `media_removed`, `verification_reset` (WhatsApp `lj_*` of the same names).
- Migration `20261220230000_admin_user_controls`.

**A34. Security and rate limits.**
- **Layers** (`platform/http/rate-limits.ts`):
  - global, 300 a minute per IP on every route except `/health` (`/ready` is inside it);
  - sign-in (`/api/firebase-auth/verify` and `/register`), `RATE_LIMIT_AUTH_PER_15MIN` (default 30) *per person*: the phone in the Firebase token, else its uid, else the IP. Verify and register share the bucket;
  - sign-in per IP, `RATE_LIMIT_AUTH_IP_PER_15MIN` (default 300): a ceiling for one address, sized for carriers that put thousands of people behind one IP;
  - refresh, `RATE_LIMIT_REFRESH_PER_15MIN` (default 120); *superseded 2026-12-21 (A36): per user, with a per-IP ceiling at 10×;*
  - every non-GET request, `RATE_LIMIT_WRITE_PER_MIN` (default 60) per user, or per IP with no valid token;
  - uploads (`/api/workers/upload-document`, `/api/employers/upload-document`, `/api/workers/voice-intro`): 20 POSTs per 15 minutes per user. A new upload route must be added to `UPLOAD_PATHS`.
  - Domain caps (20 invites a day, 50 unlocks a day, 10 reports a day) sit on top.
- **Uploads.** `platform/http/upload.ts` checks the file's first bytes (JPEG, PNG or PDF), and they must match both the extension and the MIME type. A mismatch answers 400. Multipart limits: 1 file, 10 fields of 10 KB each, 12 parts.
- **Logs and Sentry.** The error serializer drops the Postgres `detail`, `where`, `hint`, `internalQuery`, `parameters` and `query` fields and masks Indian mobile numbers (`[phone]`) and 12-digit numbers (`[number]`) in `message` and `stack`. Sentry events pass through `scrubEvent`: request body, cookies and query string are dropped, the `authorization`, `cookie`, `x-razorpay-signature` and `x-api-key` headers are removed, and `user` is reduced to its id. The logger's `service` is `worker` when started from `worker.ts` or `worker.js`, and `api` otherwise.
- **CORS and headers.** In production only `FRONTEND_URL` and the https `CORS_ORIGINS` are allowed, with credentials. The API sets no cookies. helmet adds `nosniff`, `X-Frame-Options: SAMEORIGIN` and HSTS.
- **Webhook.** The Razorpay signature is an HMAC-SHA256 over the raw body, compared in constant time. With no secret set, every signature fails. A replay is a no-op.
- **CSP** (`local-jobs-platform/Caddyfile`): `script-src 'self' 'unsafe-inline'` plus Google (Analytics, Tag Manager, Firebase and reCAPTCHA), Facebook, Razorpay and `blob:`. There is no `'unsafe-eval'` and no cdnjs.
  - *Superseded 2026-12-21 (lane D):* the Caddyfile is gone. The same headers and CSP are set by the app (`local-jobs-backend/src/platform/http/site.ts`, `SITE_CSP`), with `connect-src 'self'` for the same-origin API.
- **Not done, for later:** hashes in place of `'unsafe-inline'` (the inline scripts are in the frozen `index.html`); `multer` field limits in `modules/workers/voice.ts`; mounting the webhook before the global limiter once traffic grows.

**A35. Database and deploy.**
- **Hot paths** (`20261220160000_hot_path_speedups`): `employer_in_good_standing()` has no `SET` clause (it stays SECURITY INVOKER, with every table schema-qualified); `idx_worker_profiles_bio_trgm` (GIN, trigram) serves browse search; `idx_worker_profiles_pending_queue` serves the admin worker queue. `idx_jobs_flagged_queue` (`20261220240100`, a partial index on `created_at` for exactly the "Jobs to check" predicate) is proved with EXPLAIN in `db/tests/54_flagged_jobs_index.sql`.
- **Rules for a migration written after go-live** (WAVE3-S2):
  - `CREATE INDEX CONCURRENTLY` goes alone in its own `-- migrate:up transaction:false` file, as a single statement. Afterwards check `pg_index.indisvalid`, because `IF NOT EXISTS` skips an invalid leftover;
  - *Added 2026-12-21 (WAVE4-L2-review R1):* every such index ships with a transactional repair migration right after it, which rebuilds the index under a short `lock_timeout` if it is missing or invalid and otherwise does nothing (pattern: `20261221110300`, tested by `db/tests/61_concurrent_index_repair.sql`). After a deploy, `db/ops/verify_migration.sh indexes "$MIGRATION_DATABASE_URL"` must print `PASS  every index is valid`;
  - `ADD CONSTRAINT ... NOT VALID` first, then `VALIDATE CONSTRAINT` in a later migration;
  - no `ALTER TABLE` followed by a backfill in the same transaction, and backfills in batches;
  - no `SET NOT NULL` on a big table before a validated `CHECK (col IS NOT NULL)`.
  - The `20261220*` migrations that existed at the time held locks for about 41 s in all at 100× volume (largest: 11.8 s, 9.9 s and 9.5 s). They run in the cutover window with `api` and `worker` scaled to zero.
- **App role.** `db/ops/create_app_role.sql` runs once on the empty database (with `-v ON_ERROR_STOP=1`), then **again after the first `api` deploy**. The second run makes `credit_ledger` and `admin_logs` append-only for `localjobs_app`. `db/tests/run.sh` asserts this.
- **First admin.** Sign in, finish the short sign-up form, then in one transaction set `users.role = 'admin'`, delete the stray worker profile, and insert the `admin_roles` row `super_admin` (DEPLOY.md, "Make the first admin"). `users.role` alone opens an empty console.
- **`MIGRATION_DATABASE_URL`** may need `?sslmode=disable` on Railway's private network (dbmate asks for TLS by default).
- **`web` fails closed.** The Dockerfile `CMD` refuses to start unless `API_ORIGIN` is `https://...` and `SITE_HOST` is a bare host, so Railway keeps the previous deployment.
  - *Superseded 2026-12-21 (lane D):* `API_ORIGIN` is gone. `app` refuses to boot in production without a valid `SITE_HOST` or without `index.html` in `SITE_DIR`.
- **Env vars** are listed in `runbooks/DEPLOY.md`, "Variables". `RATE_LIMIT_AUTH_IP_PER_15MIN` (A34) is the one added in wave 3.

**A36. Identity, documents and sessions (wave 4, L1, 2026-12-21).**
- **Private documents** (`GET /api/documents/signed-url`): the owner may always ask. Anyone else must be an admin whose role has `verification.decide` (moderator, super_admin); others get 403. Every non-owner view writes `admin_logs` `document_viewed` (target: the owner; details `{ kind }`).
- **Invoice PDFs** (`GET /api/payments/invoices/:id/pdf`): the owner, or an admin with `billing.manage` (super_admin). Another admin gets 403; any other user gets 404, as before. Every admin view writes `admin_logs` `invoice_viewed` (target: the employer; details `{ invoice_id }`).
- **Worker ID re-check.** An `approved` worker who uploads a new `aadhaar_front` or `aadhaar_back` goes back to `pending` in the same transaction: `users.is_verified = false`, `verified_at` kept, and `admin_logs` `worker_reverification_required` (`admin_id` null, details `{ changed: [<column>] }`). Photo and resume uploads do not change the approval. This mirrors the employer rule.
- **Sessions** (`users.token_version`, migration `20261221100000`):
  - Both tokens carry `tv`, the version they were issued at. Tokens without it count as 0.
  - Refresh answers 401 `UNAUTHORIZED` ("Your session has ended. Please log in again.") when `tv` is not the current version, and issues the new pair at the current version.
  - **`POST /api/auth/logout`**: authenticated, no body, **204** with an empty body. It bumps the version, which ends every session on every device at its next refresh. 401 without a valid bearer. The client logs out locally whatever the answer.
  - Deletion (self or admin) and a ban bump the version through the trigger `users_revoke_sessions` (when `deleted_at` or `banned_at` goes from null to set). Restore and unban do not bring old tokens back.
  - Access tokens live out their 15 minutes.
- **Refresh rate limit:** `RATE_LIMIT_REFRESH_PER_15MIN` per user (the user in a refresh token that verifies; a token that doesn't verify counts against its IP), plus a per-IP ceiling at 10× that value. Every in-memory limit is per `api` replica; launch runs one (DEPLOY.md).
- **Indian mobiles only.** Sign-in and registration accept only `+91` followed by 10 digits starting 6–9. Any other verified number gets 400 `PHONE_NOT_SUPPORTED`, and no account is created. The app shows: "Only Indian mobile numbers (+91) can sign in. Use a mobile number that starts with 6, 7, 8 or 9." / "सिर्फ़ भारत के मोबाइल नंबर (+91) से लॉगिन हो सकता है। 6, 7, 8 या 9 से शुरू होने वाला नंबर डालें।"
- **Worker process** initialises Firebase Admin at start, so account erasure deletes the Firebase Auth user.

**A37. Jobs, scheduling and money (wave 4, L2, 2026-12-21).**
- **Job expiry** (migration `20261221110200`):
  - A job gets `expiry_date = now + LIMITS.JOB_DEFAULT_LIFETIME_DAYS` (30) when posted. The trigger `jobs_default_expiry` gives the same to any job that becomes `open` with no expiry or one already past: admin approval, restore, reopen, templates.
  - Extending (`PUT /api/employers/jobs/:id/extend`) is unchanged.
  - The worker task `expire-jobs` runs daily at 00:10 IST. It closes open jobs past expiry the way an employer's close does: waiting applications become `rejected` with `closed_reason 'job_closed'`, each worker gets `application_closed`, and the employer gets **`job_expired`** `{ jobId, jobTitle }`. That template is push and in-app only, with no WhatsApp, and links to `/employer/jobs`.
  - Reopening gives the job a fresh 30 days.
  - Until the task runs, an open job past expiry is out of the public feed, search, recommendations and invites (`notExpired()` in `modules/jobs/repository.ts`). `apply_to_job` answers `JOB_NOT_OPEN` for it.
  - Deploy backfill: open jobs with no expiry, or one already past, get `greatest(created_at + 30 days, now + 14 days)`.
- **Daily limits are IST days.** `apply_to_job` keys `application_limits.application_date` by the Asia/Kolkata date, like every other daily limit.
- **Background tasks** (`background_tasks`, migration `20261221110000`; `src/platform/tasks`):
  - `enqueueTask(trx, kind, payload, { dedupeKey?, runAfter? })` writes a task in the caller's transaction. Kinds and payloads are listed in `TaskPayloads`; handlers are registered in `src/jobs/task-handlers.ts`.
  - The worker job `run-background-tasks` (every 30 s) leases 5 at a time for 5 × 60 s + 30 s. A handler declares `maxRunMs` ≤ 60 s. A task that could no longer finish inside the lease is handed back unstarted. Only the current `lease_token` records an outcome.
  - A handler returns `done` or `continue`; `continue` means "call me again" and costs no attempt. A thrown error retries after 1, 5, 30 and 120 min. After 5 attempts the task is dead (`failed_at`), logged at error level and reported to Sentry.
  - `purge-background-tasks` deletes done tasks after 14 days and dead ones after 30.
- **Job alerts** (`job_published`): `onJobPublished(trx, job)` only enqueues the task. The fan-out runs in the worker, 200 subscribers per transaction, then the top-20 matches.
  - Rules are unchanged: once per worker per job, at most 5 a day per IST day, and the same filters.
  - Reopening a job publishes again: workers alerted before are skipped, new matches are alerted.
  - No request takes the `match_alerts` lock any more; only the fan-out does.
  - Partial index `idx_job_alert_preferences_instant_active` (`20261221110100`).
- **Notification dispatch:** a channel gets at most 10 s (`CHANNEL_TIMEOUT_MS`), then the next channel is tried. A row is started only if its worst case (4 channels × 10 s + 5 s) still fits in the 120 s lease; the rest of the batch goes back at once.
- **Employer status changes** (`PUT /api/employers/applications/:id`, `/bulk`): a hire that commits while the change waits on the row is never overwritten. The change answers 409 `CONFLICT` ("A hired candidate cannot be moved to another status"), like a change to an already-hired application.
  - The body no longer accepts `interview_scheduled_at` or `interview_location`; interviews are booked with `POST /api/interviews/schedule`. The columns stay for history.
- **Missed runs:**
  - The worker sweeps at start and every 15 minutes. Any daily or monthly job whose scheduled time in the current IST period has passed is run unless that period already succeeded, so a run missed while the worker was down still happens.
  - A failed daily or monthly run is retried within the existing 3 attempts, 15 minutes apart.
  - Jobs that run more often than hourly are not swept.
- **Free credits on switch-on:** turning employer payments on grants this IST month's free-plan credits in the same transaction, with the same rule and ledger ref (`<employer>:<YYYY-MM>`) as the 1st-of-month run, so nothing is granted twice.

**A38. List limits, queues and backend cleanup (wave 4, L3, 2026-12-21).**
- **Paged lists (#11).** These lists return the shared paged shape `{ success, data, pagination: { page, limit, total, totalPages } }` instead of the whole array. Each takes `?page&limit` (limit 1–50). The order is unchanged, with `id` breaking ties, and every row keeps its fields.

  | List | Default `limit` | Notes |
  |---|---|---|
  | `GET /api/employers/jobs/:jobId/applications` | 20 | `interview_scheduled_at` and `interview_location` are dropped (A37). |
  | `GET /api/workers/applications` | 20 | Same two fields dropped. |
  | `GET /api/employers/jobs` | 50 | Adds `counts`: `{ <status>: n }` over all the employer's jobs, for dashboard totals. |
  | `GET /api/workers/saved-jobs` | 50 | |
  | `GET /api/reports/my` | 50 | |
  | `GET /api/workers/:workerId/reviews`, `GET /api/employers/:employerId/reviews` | 50 | **Now need a signed-in user** (401 otherwise). The authz matrix row changed from PUBLIC to AUTHED. |

  - The app reads these lists with `usePagedList` (`src/shared/lib/paging.ts`), shows a "Show more" / "और दिखाएँ" button (`LoadMore`), and takes totals from `pagination.total` and `counts`.
  - **`GET /api/employers/jobs/:jobId`** (new, employer owner only: 404 missing, 403 another employer's) returns one job with the same owner fields as the list. The edit form loads its job this way and never walks the list.
  - `JobFeed` marks applied and saved jobs from the pages it has loaded. The job page (`is-applied`) and the server's duplicate refusal cover older ones.
- **Page cap (#12).** `page` above `LIMITS.PAGE_MAX` (200) answers 400 `VALIDATION_ERROR` on every public and user-facing paged endpoint, public search and `/api/public/jobs` included. It is not clamped. Junk or values below 1 still read as page 1.
  - `/api/admin/*` lists (`adminPaginationQuery`) go up to `LIMITS.ADMIN_PAGE_MAX` (100,000). They are authenticated, low volume and filterable, and the audit log and user lists legitimately run deep.
- **Expired jobs in public reads (#5, with A37).** `/api/public/jobs/:jobId`, an employer's public page, public stats and salary insights all leave out jobs past `expiry_date`.
- **In-process queue (#16).** `platform/queue.ts` holds at most 1000 waiting tasks. Past that, `enqueue` returns false, drops the task and logs one warning per overflow.
- **Job views (#16)** are batched in memory (`platform/job-views.ts`) and written every 5 s:
  - one UPDATE adds every job's count, and one INSERT writes the signed-in workers' view rows (a deleted job's rows are skipped);
  - at most 5000 jobs and 5000 rows are held; views past that are not counted;
  - `whenIdle()` and API shutdown flush the buffer.
- **Aadhaar OCR (#16)** runs in the worker. Uploading the front of an Aadhaar card stores the file and enqueues `aadhaar_ocr` `{ userId, ref }` (dedupe key: `ref`) in the upload transaction. The upload still answers `ocr: 'queued'`.
  - The handler reads the private image through `signedDocumentUrl` (15 s fetch timeout, 40 s OCR timeout) and writes the last four digits only if `aadhaar_front_url` still equals `ref`.
  - A failed fetch retries on the A37 schedule.
  - The worker needs the Cloudinary keys (DEPLOY.md).
- **Webhooks (#19).** Razorpay `subscription.*` events are acknowledged and ignored. Plans are one-off orders, so nothing ever matched the old renewal branch. The `subscription_renewal` ledger reason stays for history.
- **One copy each (#19).**
  - IST period keys: `domain/ist.ts` (`istDate`, `istMonth`); `jobs/runtime/periods.ts` is gone.
  - The worker card columns: `modules/public/worker-columns.ts`, used by browse, suggested workers and the public profile.
  - The `cities` and `health` modules have no service layer. `verification` keeps its service, because it owns a transaction and an audit row.
- **Moderation audit (m3).** A ban, an unban, and a review hide or show commit in one transaction with their `admin_logs` row. If the audit row fails, nothing changes.
- **Digest (m4).** `job-alert-digest` writes every subscriber's digest of one frequency in a single `INSERT … SELECT`. Filters, the 20-match cap, the city and the dedupe key are unchanged.

**A39. Frontend sessions, billing status and the service worker (wave 4, L4, 2026-12-21).**
- **Every sign-out goes through `useAuthStore.logout()`** (the Log out buttons, a ban, a refresh the server rejects). `onSignOut(listener)` in `store/authStore.ts` hands listeners the outgoing `{ token, refreshToken }` before they are cleared. `app/sessionCleanup.ts`, installed in `main.tsx`, then does three things:
  - clears the React Query cache. It does the same when a different user signs in without logging out first.
  - switches push off for the device: `DELETE /api/notifications/push-tokens` with the outgoing access token, then Firebase `deleteToken`.
  - calls `POST /api/auth/logout` (A36) with the outgoing access token.

  The last two are best effort: never awaited, never retried, and a 401 never triggers a refresh. The local logout has always finished first.
- **`useBillingStatus()`** returns `{ known, employerPays, employerFree, workerPays, freeJobLimit }`. `employerPays` and `employerFree` are true only once the server has answered, so while loading or failing with nothing cached, both are false.
  - Paid-only UI keys on `employerPays`, and free-only UI (free-launch panels and notes) on `employerFree`.
  - An `INSUFFICIENT_CREDITS` answer from the server opens the buy sheet unless the status says free.
- **Service worker navigations** (`public/sw.js`): network first, with a 5-second deadline. After the deadline, or at once if the network fails, the cached shell answers. With no cached shell it keeps waiting for the network.
