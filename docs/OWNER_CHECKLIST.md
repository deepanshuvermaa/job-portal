# Owner checklist: from this patch to production

These steps need the owner's accounts, money or legal judgement, so the code cannot do them. Work through them in order.

How to deploy is in [runbooks/DEPLOY.md](runbooks/DEPLOY.md). What to do when something breaks is in [runbooks/INCIDENTS.md](runbooks/INCIDENTS.md).

## 0. Bring the code in

1. On the device you commit from, check out `main` at `8ae1e97`.
2. Apply the patch: `git apply --binary LOCALJOBS-production.patch`.
3. Review it, then commit on a branch.
4. Open a pull request and let CI run.
   - CI covers backend typecheck and tests on PostgreSQL 16, `db:test`, frontend lint, tests and build, and the smoke e2e.
   - Merge only when it is green.
5. Untrack the per-machine settings file in the same commit: `git rm --cached .claude/settings.local.json`. The patch already lists it in `.gitignore`. Its old version in history holds a password (see §1).

## 1. Security: before anything is deployed

- [ ] **Rotate the admin password.** Its plaintext is in git history: a comment in `local-jobs-backend/src/config/env.ts` and the old `.claude/settings.local.json`. Treat it as public.
- [ ] **Rotate every secret that ever lived in this repo or its old hosts:**
  - JWT secrets;
  - Razorpay key secret and webhook secret;
  - Cloudinary API secret;
  - the Firebase service-account key (delete the old key in Google Cloud IAM);
  - the old Supabase keys (revoke them; the project is being retired).
- [ ] Optionally, purge the leaked values from git history with `git filter-repo`. Rotating is what protects you; purging only tidies up.
- [ ] **Firebase console:**
  - authorized domains = your production and staging domains only (the apex and `www`);
  - SMS region policy = allow India only;
  - turn on App Check for the web app.
- [ ] **Google Cloud → Credentials:** restrict the Firebase web API key to your domains (HTTP referrers).

## 2. Railway and your domain

The full step-by-step, with every variable, is in DEPLOY.md, "First production deploy with a custom domain". What only you can do:

- [ ] **Own a domain** and be able to edit its DNS. Pick the final address now: the app and its API live at `https://<domain>`, and `https://www.<domain>` redirects there.
  - Your DNS host must support an **ALIAS, ANAME or CNAME-flattening record at the apex**. If it does not, move DNS hosting to one that does (Cloudflare is free). With Cloudflare, set the Railway records to "DNS only".
- [ ] Create one Railway project with **two services**: `postgres` (PostgreSQL 16) and `app`. `app` is built from the repo root (leave Root directory empty); it runs the website, the API and the background worker in one process. Keep it at **one replica**.
- [ ] In Railway, add the custom domains `<domain>` and `www.<domain>`, both on `app`. Create the DNS records Railway shows (CNAME for `www`, ALIAS/ANAME for the apex). Wait until each shows as active.
- [ ] As the database owner, run `local-jobs-backend/db/ops/create_app_role.sql` before the first deploy (it creates the least-privilege role `localjobs_app`), and **again right after the first deploy** has migrated the database. Only the second run makes the credit ledger and the admin log append-only (DEPLOY.md, step 5).
  - `DATABASE_URL` on `app` uses that role, typed by hand: not Railway's suggested `${{Postgres.DATABASE_URL}}`, which is the owner and makes production refuse to boot.
  - `MIGRATION_DATABASE_URL` on `app` uses the owner role; only the pre-deploy migration reads it.
- [ ] Set every required variable in DEPLOY.md, "Variables". The ones that name your domain are `SITE_HOST=<domain>` and `VITE_SITE_URL=https://<domain>`.
  - Leave `VITE_API_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `SITE_DIR`, `RUN_WORKER` and `NODE_ENV` unset. There is no `API_ORIGIN` any more.
  - Production refuses to boot, or the build fails, if a required one is missing, and Railway keeps the previous deployment.
  - Optional tuning: `RATE_LIMIT_AUTH_IP_PER_15MIN` (default 300), the sign-in ceiling per IP. Many mobile users share one carrier address, so keep it well above `RATE_LIMIT_AUTH_PER_15MIN` (30 per person). Raise it if sign-ins from one network start answering 429.
- [ ] **Firebase console → Authentication → Authorized domains:** add `<domain>` and `www.<domain>`. Phone sign-in does not work on a domain that is not listed.
- [ ] Turn on Railway scheduled backups: daily, kept for 7 days or more.
- [ ] Make a staging environment first, with its own staging domain, and do everything below there before production.
- [ ] After the deploy, run `integration/scripts/smoke-prod.sh https://<domain>`. It must end with "All checks passed."

## 3. Moving the data off Supabase (once)

Follow `local-jobs-backend/db/ops/MIGRATE_FROM_SUPABASE.md`.

1. **Rehearse on staging.** The run must end with "credits = ledger" for every employer.
2. Take a backup.
3. Run it for production in a quiet hour.
4. **Approve the Aadhaar mask.** Migration `…0600_mask_aadhaar_IRREVERSIBLE` keeps only the last four digits. It refuses to run until you approve it as the runbook describes. It cannot be undone, which is the point.
5. Make yourself admin: follow DEPLOY.md, "Make the first admin". It needs three statements, not one: `users.role = 'admin'` alone opens an empty console, and the `admin_roles` row with `super_admin` is what grants the permissions.
   - Admins who existed before the Supabase data move became `super_admin` automatically; a fresh database has none.
   - Give later admins a narrower role in `admin_roles`: `moderator` or `support`. The permissions are in `modules/admin/permissions.ts`.
6. **Make old KYC files private.** Aadhaar, PAN, GST and licence images uploaded before this release are public Cloudinary links: anyone holding one can open it.
   1. In the app service (`railway ssh --service app`), run `npm run ops:convert-legacy-kyc`. It is a dry run: it prints how many files it would convert and which it cannot.
   2. Run `npm run ops:convert-legacy-kyc -- --apply`. Re-run until `found` is 0, apart from the `skipped` items.
   3. Anything under `skipped` (another Cloudinary account, or a file that is not an image) needs a person. The output names the table, column and row, never the link.

## 4. Third-party accounts

- [ ] **Razorpay (not needed to launch).** The platform starts with employer payments switched off and everything free. Do this the day you decide to charge:
  - Razorpay will only activate live mode after it has checked your public website. The Terms, Privacy, Refund and Cancellation, Grievance and Contact us pages are public at `/terms`, `/privacy`, `/refund-policy`, `/grievance` and `/contact`, and are linked from each other and from Account. Fill in their `[PLACEHOLDERS]` first (§5). Start this early: KYC and the website review take days, and the free period is the time to do it. Razorpay usually also wants the policy links on the home page. The landing page is frozen, so adding a footer link row there is your call.
  - live keys `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` on `app`;
  - webhook URL `https://<domain>/api/payments/webhook`, events `payment.captured`, `payment.failed`, `order.paid` and `subscription.charged`, with its secret as `RAZORPAY_WEBHOOK_SECRET`;
  - then switch employer payments on in the admin console (Payments), and make **one real low-amount purchase** and check the credits, the ledger and the invoice PDF.
  - **Switching payments on.**
    - Only a `super_admin` can do it, at `/admin/billing`. The page shows Razorpay readiness, and the switch refuses to turn on until all three Razorpay variables are set.
    - It takes effect at once on the server and in the app within about 30 seconds.
    - Contacts unlocked while free stay unlocked.
    - Switching off again is always allowed.
  - **Worker payments.** That switch is reserved: workers are charged for nothing until a paid worker feature is built.
- [ ] **Support contact (optional, a build variable).** Set `VITE_SUPPORT_PHONE` and `VITE_SUPPORT_EMAIL`, which the suspended-account screen shows. Use the same values as the Contact us page.
- [ ] **WhatsApp (Meta Cloud API).** Create and get approved these 31 templates, each in Hindi (`hi`) and English (`en`). Their variables are in `local-jobs-backend/src/platform/notify/templates.ts`.
  - **Accounts:** `lj_account_verified`, `lj_account_rejected`.
  - **Jobs:** `lj_job_approved`, `lj_job_rejected`, `lj_job_admin_update`, `lj_job_alert_instant`, `lj_job_alert_digest`, `lj_job_invite`.
  - **Applications and hiring:** `lj_application_received`, `lj_application_shortlisted`, `lj_application_rejected`, `lj_application_withdrawn`, `lj_application_closed`, `lj_application_reopened`, `lj_contact_unlocked`, `lj_hire_confirm_request`, `lj_hired`, `lj_hire_offer_lapsed`.
  - **Interviews:** `lj_interview_scheduled`, `lj_interview_response`, `lj_interview_cancelled`, `lj_interview_cancelled_admin`, `lj_interview_reminder_24h`, `lj_interview_reminder_2h`.
  - **Payments:** `lj_payment_receipt`.
  - **Trust and safety:** `lj_report_resolved`.
  - **Admin actions on a person (User 360):** `lj_posting_suspended`, `lj_posting_restored`, `lj_contact_revoked`, `lj_media_removed`, `lj_verification_reset`.
  - Until a template is approved, that message still arrives in the app inbox and, for urgent ones, by push or SMS.
- [ ] **MSG91.** Register the DLT sender and template, then set the flow ID (DEPLOY.md). SMS is only a fallback for urgent messages.
- [ ] **Web push.** Create the Web Push key pair in Firebase (Cloud Messaging), then set `VITE_FIREBASE_VAPID_KEY` on `app` and redeploy.
- [ ] **Sentry (optional, recommended).** Create two projects, `localjobs-api` and `localjobs-web`.
  - Set `SENTRY_DSN` and `VITE_SENTRY_DSN` on `app`.
  - Reports carry no phone numbers, cookies or request data.
- [ ] **Analytics in `index.html`.** The landing page loads Google Analytics with `G-XXXXXXXXXX` and a Facebook Pixel with `YOUR_PIXEL_ID`, both placeholders.
  - Either put in real IDs and add a consent line, or remove both scripts.
  - `index.html` was frozen in this run, so this edit is yours.
  - The commented-out chat widget at the end of `index.html` (from a separate Railway service, `rag-anything-production.up.railway.app`) is switched off. The app's content policy would block it if it were switched on.

## 5. Business and legal

- [ ] **Invoices.** Set `SELLER_LEGAL_NAME`, `SELLER_GSTIN`, `SELLER_ADDRESS` and `SELLER_STATE` (the state decides CGST+SGST or IGST). Have a CA review one sample invoice.
- [ ] **Legal pages.** They show owner-only details as highlighted `[PLACEHOLDERS]`:

  | Placeholder | Means |
  |---|---|
  | `[COMPANY_NAME]`, `[COMPANY_ADDRESS]` | Your registered entity |
  | `[GRIEVANCE_OFFICER_NAME]`, `[GRIEVANCE_EMAIL]`, `[GRIEVANCE_PHONE]` | The grievance officer the IT Rules require |
  | `[ACKNOWLEDGE_HOURS]`, `[RESOLVE_DAYS]` | Grievance timelines |
  | `[FINANCIAL_RETENTION_YEARS]` | How long invoices and payment records are kept |
  | `[MONEY_REFUND_RULE]`, `[PAYMENT_FAILURE_RESOLUTION_DAYS]` | Refund terms |
  | `[GOVERNING_LAW_AND_CITY]` | Jurisdiction |
  | `[SUPPORT_EMAIL]`, `[SUPPORT_PHONE]`, `[SUPPORT_HOURS]` | The public Contact us page (`/contact`), which Razorpay's website review requires. Use the same contact as `VITE_SUPPORT_EMAIL` / `VITE_SUPPORT_PHONE`. |

  - The text is in `local-jobs-platform/src/features/legal/strings.*.ts`, in English and Hindi.
  - Check that none is left: `grep -rnoE "\[[A-Z_]{4,}\]" local-jobs-platform/src/features/legal`.
  - Then have a lawyer read the privacy policy and terms.
- [ ] **Testimonials on the landing page.** Confirm they are real people who agreed to be shown, or remove them.
- [ ] **Retention windows.** Confirm the data-retention periods in the privacy policy match what the deletion job does (`process-deletions`, `purge-job-runs`).

## 6. Go-live checks (staging first, then production)

- [ ] **`/health` and `/ready` on `https://<domain>`.** The `app` logs show "API listening" and "scheduler started", and `job_runs` gets rows every few minutes.
- [ ] **Worker flow on a cheap Android phone, in Hindi:**
  1. sign up with OTP;
  2. fill the profile;
  3. see nearby jobs;
  4. apply;
  5. get the notification.
- [ ] **Employer flow (free launch mode):**
  1. sign up;
  2. post a job: it is live at once;
  3. see matching workers and invite one;
  4. tap "Show number" on an applicant (free);
  5. schedule an interview;
  6. mark hired, and the worker confirms.
- [ ] **Admin:**
  1. approve the employer's verification;
  2. open the job in Job 360 and pause it, then reopen it;
  3. resolve a report;
  4. check that the audit log shows all three.
- [ ] **Paid mode, only on the day you switch payments on:** buy a small pack, unlock a worker, and download the invoice.
- [ ] **Account:** export your data, then delete a test account, and confirm it is gone after the deletion job runs.
- [ ] **Load test on staging only.** Run the k6 script in `loadtest/` (README there), and never against production.

## 7. After launch

- [ ] For the first two weeks, look at Sentry, Railway logs and the admin queues (reports, held jobs, verifications) every day.
- [ ] Each quarter, do a restore drill: restore a backup into staging (DEPLOY.md, "Backups").
- [ ] Each month, run the "credits = ledger" check (INCIDENTS.md). It must return zero rows.
- [ ] Docker volumes left over on this development machine, of unknown origin, are yours to keep or delete. Nothing in the app needs them.
