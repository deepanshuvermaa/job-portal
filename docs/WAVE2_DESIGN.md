# Wave 2 design: the product loop (HLD + LLD)

**Binding for Wave 2 workers.** Read [ARCHITECTURE.md](ARCHITECTURE.md), [UX_PRINCIPLES.md](UX_PRINCIPLES.md) and [CONTRACTS.md](CONTRACTS.md) first; this file only adds to them.

Wave 2 starts from the **integrated Wave 1 tree**.

## 0. How Wave 2 is organised

**Lanes.** Each lane owns a vertical slice: migrations, backend modules and a frontend feature folder.

| Lane | Slice |
|---|---|
| W2-A | Notifications |
| W2-B | Contact unlock and monetization |
| W2-C | Hire loop, geo and matching |
| W2-D | Admin console, compliance and the worker framework |
| W2-E | Profile completion, full i18n/a11y sweep and page splits. Runs **after** A–D are integrated (Wave 2b). |

**Walking skeleton first.** Before the lanes start, the supervisor lands the shared interfaces in the Wave 2 base, so every lane codes against real code, not assumptions:
- the `notification_outbox` table and `platform/notify/enqueue.ts` (`enqueueNotification`);
- `src/jobs/types.ts` (`JobDefinition`, `JobContext`);
- `domain/events.ts` (event names);
- the `features/*/strings.ts` registry pattern, which already exists from S4.

**Supervisor-owned files** (lanes request changes in their reports, and the supervisor applies them at integration):
- `src/app.ts` (router mounting);
- frontend `App.tsx` and route table;
- `BottomNav`;
- `shared/ui/**` (except additions approved in advance);
- `database.types.ts` (regenerated at integration).

**Migration timestamp ranges** (no collisions):

| Lane | Range |
|---|---|
| A | `20261220010000–20261220019999` |
| B | `…020000–…029999` |
| C | `…030000–…039999` |
| D | `…040000–…049999` |
| E | `…050000–…059999` |

**Money columns.** New ones are integer paise (`*_paise`).

## 1. HLD additions

```
request ──► service ──► repository (Kysely, same transaction) ──► enqueueNotification(trx, …)
                                                                        │ outbox row (same transaction)
worker process ──► jobs/dispatch-notifications.job.ts ──► Notifier (whatsapp | fcm | sms | console)
                    jobs/*.job.ts (expiry, grants, reminders, digests, purges) claim job_runs(name, period)
```

**Transactional outbox.** A notification is enqueued in the **same DB transaction** as the state change that causes it. The worker delivers it with retries. No request ever blocks on WhatsApp, FCM or SMS.

## 2. W2-A: Notifications

**Data**
- `notification_outbox`: `id uuid`, `user_id`, `template`, `params jsonb`, `channels text[]`, `status` (pending|sent|failed|skipped), `attempts`, `next_attempt_at`, `last_error`, `created_at`, `sent_at`.
  - The supervisor creates it in the skeleton.
  - It also carries a unique `dedupe_key`, nullable: unique (user_id, template, dedupe_key).
- `notification_preferences`: `user_id` PK, `whatsapp bool` (mirrors `users.whatsapp_opt_in`), `push bool`, `sms_fallback bool`, `quiet_hours` (default 21:00–08:00 IST).
- `push_subscriptions`: `user_id`, `endpoint` unique, `p256dh`, `auth`, `created_at`, `last_seen_at`.
- The existing `notifications` table stays the in-app inbox. The dispatcher writes one in-app row for every outbox row.

**Backend**
- `platform/notify/`: a `Notifier` interface `send(user, rendered) → result` with adapters:
  - `console` (dev and test);
  - `whatsapp-cloud` (Meta Graph API templates, env `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`);
  - `fcm-webpush` (Firebase Admin messaging);
  - `msg91-sms` (template id per message).
  - Production with missing config for an enabled channel → refuse to boot.
- `platform/notify/templates.ts`: one registry. Each template has an id, EN and HI text, the WhatsApp template name and its variable order, and allowed channels.
  - Templates: `application_received`, `application_shortlisted`, `contact_unlocked`, `interview_scheduled`, `interview_reminder_24h`, `interview_reminder_2h`, `interview_response` (accepted/declined/reschedule), `hire_confirm_request`, `hired`, `job_alert_digest`, `payment_receipt`, `account_verified`, `account_rejected`.
- `jobs/dispatch-notifications.job.ts`: runs every 30 s and claims pending rows with `FOR UPDATE SKIP LOCKED`. Channel order is WhatsApp (if opted in) → push → SMS fallback (only for interview and hire templates). It respects quiet hours (except T−2h reminders), retries with exponential backoff (5 attempts max) and records the result.
- Endpoints: `GET/PUT /api/notifications/preferences`, `POST/DELETE /api/notifications/push-subscriptions`, plus the existing list and read endpoints (owner-scoped since Wave 1).

**Frontend** (`features/notifications`)
- Inbox page: grouped by day, unread dot, deep links into the target screen.
- Preferences screen.
- Push permission prompt: asked **after** the first application or job post, never on first load.
- Service worker push and click handlers: sw.js is owned by this lane in Wave 2.

**Tests**
- Each adapter against a mocked HTTP server.
- Dispatcher: retries, quiet hours, opt-out, dedupe.
- Templates: EN/HI parity, and every variable is supplied.

## 3. W2-B: Contact unlock and monetization

**Data**
- `contact_unlocks`: `id`, `employer_id`, `worker_id`, `application_id` (nullable), `credits_spent int`, `created_at`, unique (employer_id, worker_id).
- RPC `unlock_contact(p_employer_id, p_worker_id, p_application_id) → (unlock_id, already bool)`. It's idempotent, calls `spend_credit` with reason `contact_unlock` and ref_id `<employer>:<worker>`, and inserts the row in the same transaction.
- `invoices`: `id`, `invoice_no` (unique, `LJ/2026-27/000123`, sequential per financial year via an `invoice_counters` row lock), `employer_id`, `credit_transaction_id` unique, `taxable_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `total_paise`, `place_of_supply_state`, `buyer_gstin` (nullable), `buyer_name`, `issued_at`, `pdf_url` (private Cloudinary).
- Prices are **GST-inclusive**. The tax split is CGST+SGST if the buyer's state equals `SELLER_STATE`, else IGST at 18%.
- Retire `connections`: stop all writes and drop the admin approval UI. Keep the table read-only for history (a migration marks it deprecated with a comment).

**Backend**
- `modules/unlocks`: `POST /api/unlocks { worker_id, application_id? }`, then `GET /api/unlocks/:worker_id` (contact: phone plus a `wa.me` link).
  - Rules: the worker applied to one of this employer's jobs, **or** the worker is verified and browsable.
  - Rate limit: 50 unlocks per employer per day.
  - Enqueues `contact_unlocked` to the worker.
- Remove the admin application gate and the admin connection approval endpoints. Employers see applicants immediately.
- `modules/payments`: on `apply_payment` success, create the invoice (same transaction, through an `issue_invoice` RPC or the repository), enqueue `payment_receipt`, and generate the PDF asynchronously (job `generate-invoice-pdf`, pdfkit, Hindi-safe font). `GET /api/payments/invoices`, `GET /api/payments/invoices/:id/pdf` (signed URL).
- Plan limits: `max_active_jobs` is enforced when a job is created or reopened (403 `PLAN_LIMIT` with an upgrade hint).
- Jobs:
  - `grant-free-monthly.job.ts`: the 1st of each month, IST; `grant_credits` with `free_monthly` for employers without an active paid plan.
  - `expire-subscriptions.job.ts`: daily.
- No-show refund: `POST /api/interviews/:id/no-show`, within 48 h of the slot, at most 2 per employer per month. It calls `refund_credit` with reason `no_show_refund`.

**Frontend** (`features/unlocks`, `features/payments`)
- On the applicant card, an "Unlock contact" action with the credit cost and balance; when unlocked, Call and WhatsApp buttons.
- Credits screen: balance, packs, plans, ledger history (spend, refund, grant, purchase) and invoices list with download.
- Out of credits: a bottom sheet to buy, then return to the action that triggered it.

**Tests**
- Unlock idempotency, authorisation, rate limit.
- Invoice numbering under concurrency, tax split, inclusive rounding (the paise sum is exact).
- Plan limit; no-show refund window and cap.

## 4. W2-C: Hire loop, geo and matching

**Data**
- `cities`: `id`, `name`, `name_hi`, `state`, `lat`, `lng`, `population`.
  - Seeded from GeoNames `cities15000` (CC BY 4.0, attribution in the legal page) and filtered to India.
  - Merged with the 222 names in `data/cities.json`; Hindi names come from GeoNames alternate names where available, otherwise left blank.
- Add `lat`, `lng` to `jobs` and `worker_profiles`, filled from the city (exact geocoding is deferred) and backfilled by migration.
- `scheduled_interviews`: `worker_response` (pending|accepted|declined|reschedule_requested), `responded_at`, `reschedule_note`.
- `applications`: `hire_confirmed_by_employer_at`, `hire_confirmed_by_worker_at`.
- `jobs.vacancies_filled`. The job is set to `filled` automatically when `vacancies_filled >= vacancies`.
- RPCs:
  - `confirm_hire(p_application_id, p_actor_id)` is idempotent per side. When both sides have confirmed, it sets status `hired`, increments `vacancies_filled` and may fill the job.
  - `search_jobs(p_lat, p_lng, p_radius_km, filters…, p_limit, p_offset)` uses a haversine expression, with a bounding-box prefilter on indexed lat/lng.
  - `recommend_jobs(p_worker_id, p_limit, p_offset)` scores skills overlap (40), distance (30), salary fit (20) and recency (10), all in SQL.

**Backend**
- Interviews: worker responses (`POST /api/interviews/:id/respond`), notifications both ways, and the reminder job `interview-reminders.job.ts` (T−24h and T−2h, deduped).
- Hire: `POST /api/applications/:id/confirm-hire`, callable by either side. When confirmed, enqueue `hired`, and schedule the review prompt for +7 days (job `review-prompts`).
- Jobs feed: `GET /api/jobs/search?lat&lng|city&radius_km=5|10|20|50&…` returns `distance_km`. Workers' recommended endpoint uses `recommend_jobs`.
- `job-alert-digest.job.ts`: daily at 09:00 IST (instant alerts are sent through the outbox on job publish).

**Frontend** (`features/jobs`, `features/interviews`, `features/applications`)
- Job feed: a radius chip row (5/10/20/50 km), distance on cards ("3 km door"), salary via `formatSalary`, benefit chips, a verified badge, and the scam warning with Report.
- Worker interview card: Accept / Decline / Ask to reschedule, with an "Add to calendar" link.
- Hire confirmation prompt for both sides. Review prompt sheet.
- Application timeline, using `ApplicationTimeline`, now wired to real data.

**Tests**
- Haversine correctness on known city pairs; radius filtering.
- Recommend ordering.
- `confirm_hire` from both sides and idempotency; auto-fill on the last vacancy.
- Reminders deduplicated.

## 5. W2-D: Admin console, compliance and the worker framework

**Worker framework** (lands first)
- `src/worker.ts` loads every `jobs/*.job.ts` (by directory scan) and schedules each `JobDefinition { name, schedule (cron, IST), run(ctx) }`.
- Before running, a job claims `job_runs(job_name, period_key)` with a unique insert, so it runs once per period even with many instances.
- It records duration, outcome and error. Graceful shutdown on SIGTERM.
- Railway: a separate `worker` service, same image, start command `node dist/worker.js`.
- Purges: `purge-otps` (7 days) and `purge-job-views` (90 days), using S2's functions.

**Admin**
- Roles: `admin_roles(user_id, role)` with role in super_admin|moderator|support. Permission checks are a single `requireAdminPermission(permission)` map.
- Queues: employer verification, worker ID check, flagged jobs, reports.
  - Each queue shows the SLA age (amber over 24 h, red over 48 h) and supports bulk approve/reject with a reason.
- User 360: profile, jobs or applications, payments and ledger, unlocks, reports, and the admin log trail.
- Audit log viewer: filterable, read-only.
- Moderation rules engine (pure function, tested):
  - **Risky keywords:** a job is auto-flagged when it contains phrases such as "registration fee", "deposit", "security amount", "pay to apply" or "processing fee" (EN and HI).
  - **Trust score:** jobs are auto-published or held using the trust score.
  - **Unverified cap:** an unverified employer is limited to 1 active job.

**Compliance**
- Pages: `/terms`, `/privacy`, `/refund-policy`, `/grievance`. Drafts are bilingual, version `2026-12-draft`, with owner placeholders such as `[GRIEVANCE_OFFICER_NAME]`.
- `POST /api/account/export`: builds a JSON export of the user's data, delivered by a signed link.
- `POST /api/account/delete-request`: soft delete plus anonymisation after 30 days (job `process-deletions`), keeping financial records for 8 years as required for GST.
- Re-consent prompt for existing users (Terms version and WhatsApp opt-in).

**Frontend** (`features/admin`, `features/legal`, `features/account`)
- An admin shell with a sidebar (desktop-first; usable on mobile).
- Split the 1,051-line AdminDashboard into features.

## 6. W2-E (Wave 2b): profile completion and the quality sweep

- Profile completion:
  - Worker: experience, minimum salary, joining days, shift, languages, locality, résumé (prefill), voice intro, photo.
  - Employer: GST/PAN, address, locality, pincode, business proof, logo.
  - Backed by `ProfileCompletionScore`. Each field saves on its own (autosave), and the profile shows its completion percentage.
- KYC: a `manual` provider (admin reviews private docs through signed URLs) and a `digilocker` interface stub.
- 100% EN/HI on every worker and employer surface; backend codes translated.
- Accessibility sweep: run axe across all routes in CI.
- Split JobDetails, PostJob and the other oversized pages.

## 7. Done criteria for every Wave 2 lane

- Builds and tests green on real PG16 (backend) and vitest (frontend).
- New migrations apply on top of Wave 1, and the smoke tests are extended.
- Every new screen passes UX_PRINCIPLES, with screenshots at 390 px in HI and EN.
- No duplication (jscpd budget under 3%), no `any`, no `console`.
- The final report follows README rule 10.
