# Deploying LocalJobs on Railway

Everything runs in one Railway project with two environments, **staging** and **production**. Each environment has **two services**: the database and one app service.

| Service | Root directory | Config file | What it runs |
|---|---|---|---|
| `postgres` | — | Railway PostgreSQL **16** | The database. Turn on scheduled backups. |
| `app` | the repo root (leave it empty) | `railway.json` at the repo root (the default) | One Docker image built from the repo-root `Dockerfile`. Pre-deploy `npm run db:migrate`, then `node dist/server.js`: the web app, the API under `/api`, `/health` and `/ready`, and the background worker (notification delivery every 30 s, background tasks, invoice PDFs, monthly free credits, reminders, digests, job expiry, purges, erasure). Healthcheck `/health`. |

**Networking and domains.** `<domain>` stands for the owner's own domain, for example `example.com`. Nothing in the code names a domain; it all comes from the variables below.

| Service | Public address | Notes |
|---|---|---|
| `app` | `<domain>` (the apex) and `www.<domain>` | `www.<domain>` answers a 308 to the apex, so there is one canonical address. The browser calls the API on the same origin (`https://<domain>/api/...`): no CORS, no second domain. |
| `postgres` | none | `app` reaches it over the private network (`DATABASE_SSL=false`). |

**Replicas: launch runs exactly one replica of `app`, and `railway.json` sets `numReplicas: 1`.** Rate limits and the 60-second user-status cache are held in memory per process. So every limit below is per replica: with N replicas a client gets up to N times each limit, and a ban can take up to a minute longer on a replica that cached the old status. A shared store (Redis) is the change to make before scaling out. If you ever add a replica anyway, set `RUN_WORKER=false` on it, so that exactly one process runs the scheduler. A second scheduler would be safe (jobs claim each period in `job_runs`), but it is wasted work. `node dist/worker.js` still runs the worker alone, for a later split.

**Behind Railway's proxy.** Railway terminates TLS and forwards to the app, so the app sets `trust proxy` to exactly one hop. `req.ip` is the client address that Railway's edge appended, which is what the rate limits and logs use. `GET /health` is answered before any limiter or database call, so Railway's probe stays cheap. Static files are served before every rate limiter, so loading the site never uses up a visitor's API limits.

**Shutdown.** On a redeploy Railway sends SIGTERM. The process stops taking requests, then lets running jobs finish, then writes queued side effects, then closes the database pool. It exits by itself within 25 seconds.

**`NODE_ENV` is set in the image** (`production`). Don't set it on the service.

## Variables

"Required" means the service refuses to boot without it. "Build" variables are baked into the web app by `vite build` inside the Docker build; Railway passes service variables to the Dockerfile as build arguments, so changing one needs a redeploy. Everything else is read at start-up.

### Runtime

| Variable | Required | Example | Notes |
|---|---|---|---|
| `SITE_HOST` | yes | `example.com` | The bare apex domain: no `https://`, no `www.`, no port or path. `www.<SITE_HOST>` redirects here, and the app's own origin is `https://<SITE_HOST>`. |
| `DATABASE_URL` | yes | `postgresql://localjobs_app:<app password>@postgres.railway.internal:5432/railway` | The least-privilege `localjobs_app` role (step 1), **not** the `DATABASE_URL` Railway offers by default, which is the owner. Production refuses to boot when this connects as a superuser or as a role that owns the tables, with a log line naming the role. Add no `sslmode` here; TLS for the app is `DATABASE_SSL`. |
| `MIGRATION_DATABASE_URL` | yes | `postgresql://postgres:<owner password>@postgres.railway.internal:5432/railway?sslmode=require` | The owner role, read only by the pre-deploy migrate (`npm run db:migrate` runs `db/migrate.cjs`, which runs dbmate inside the same image). The running app's config never reads it. See "Database URLs" below for `sslmode` and `lock_timeout`. |
| `DATABASE_SSL` | no | `false` | `false` on the private network. Default `false`. |
| `DATABASE_POOL_MAX` | no | `10` | One pool serves both the API and the worker. |
| `RUN_WORKER` | no | `true` | Default `true`: run the scheduler and background tasks in this process. Set `false` only on extra replicas. |
| `SITE_DIR` | no | | Where the built web app is. The image puts it at `/app/public`, the default. Leave it unset. |
| `JWT_SECRET` | yes | 48 random characters | At least 32 in production; must differ from the refresh secret. |
| `JWT_REFRESH_SECRET` | yes | 48 random characters | |
| `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | no | `15m`, `30d` | |
| `FIREBASE_PROJECT_ID` | yes | `my-project-1234` | |
| `FIREBASE_SERVICE_ACCOUNT` | yes | the service-account JSON, on one line | Sign-in, push, and deleting the Firebase user when an account is erased. |
| `FIREBASE_AUTH_EMULATOR_HOST` | never | | Production refuses to boot if set. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | yes | | Uploads, signed links to private documents, and Aadhaar OCR in the background tasks. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | not at first | `rzp_live_...` | Optional while employer payments are off. Set all three or none. The admin console refuses to switch payments on until all three are present. |
| `PAYMENTS_MOCK` | never | | Production refuses to boot if `true`. |
| `NOTIFY_CHANNELS` | no | `whatsapp,fcm,sms` | Default `console`, which only logs. See "Notifications and invoices". |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | with `whatsapp` | | |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | with `sms` | | |
| `WHATSAPP_API_BASE`, `MSG91_API_BASE` | no | | Defaults to the providers' own addresses. |
| `SELLER_LEGAL_NAME`, `SELLER_GSTIN`, `SELLER_ADDRESS`, `SELLER_STATE` | for invoices | `Maharashtra` | |
| `SENTRY_DSN` | no | | The API and worker project. |
| `LOG_LEVEL` | no | `info` | |
| `RATE_LIMIT_GLOBAL_PER_MIN`, `RATE_LIMIT_WRITE_PER_MIN`, `RATE_LIMIT_AUTH_PER_15MIN`, `RATE_LIMIT_REFRESH_PER_15MIN` | no | `300`, `60`, `30`, `120` | |
| `RATE_LIMIT_REFRESH_PER_15MIN` (keying) | | | Token refresh counts per person (the user in a valid refresh token; an unverifiable token counts against its IP). One IP is also capped at 10× this value. |
| `RATE_LIMIT_AUTH_IP_PER_15MIN` | no | `300` | Sign-in ceiling per IP. `RATE_LIMIT_AUTH_PER_15MIN` counts per person (the phone in the Firebase token); this one bounds one address, and is high because many mobile users share one carrier IP. |
| `FRONTEND_URL` | no | | Defaults to `https://<SITE_HOST>`. Leave it unset. |
| `CORS_ORIGINS` | no | | Extra origins allowed to call the API from a browser. The app itself is same-origin and needs none. Leave it unset. |
| `PORT` | no | | Railway sets it. |

### Database URLs

- **Two roles, two URLs.** `DATABASE_URL` is `localjobs_app`, which can read and write rows but not change the schema, the credit ledger or the admin log. `MIGRATION_DATABASE_URL` is the owner, which only the migration uses.
- **The owner URL is visible to the app process.** One service means the pre-deploy step and the app share the service's variables, so the owner password is in the running app's environment. That is accepted: the app's config never reads `MIGRATION_DATABASE_URL` (only `db/migrate.cjs` does), the boot check above keeps the app itself on the least-privilege role, and Railway variables are visible only to project members. Treat the owner password like the JWT secrets. Rotate it if anyone with project access leaves.
- **TLS (`sslmode`), for `MIGRATION_DATABASE_URL` and for any `psql` you run:**
  - private network (`*.railway.internal`, from the service): `?sslmode=require`. If the pre-deploy step fails with `SSL is not enabled on the server`, use `?sslmode=disable`. That is acceptable only on the private network, which Railway encrypts.
  - Railway's public TCP proxy (`*.proxy.rlwy.net`, for example `psql` from your laptop): always `?sslmode=require`.
  - **Never `sslmode=prefer` or `allow`:** they silently fall back to an unencrypted connection.
- **Lock timeout.** Migrations run while the previous deployment is still serving. `npm run db:migrate` adds `lock_timeout=5s` to `MIGRATION_DATABASE_URL` unless the URL already sets one, so a migration that cannot get its lock within 5 seconds fails instead of making every request wait behind it. The pre-deploy step then fails, and Railway keeps the previous deployment serving. Redeploy in a quieter minute. Don't set it higher without a reason.

### Build (the web app)

| Variable | Required | Example | Notes |
|---|---|---|---|
| `VITE_SITE_URL` | yes | `https://example.com` | The public address, `https://<SITE_HOST>`. It fills the canonical, `og:` and JSON-LD URLs in `index.html`, and generates `sitemap.xml` and `robots.txt`. The build fails without it. A pasted path or trailing slash is dropped. |
| `VITE_API_URL` | no | | Leave it unset: the app calls `/api` on its own origin. |
| `VITE_BASE_PATH` | no | `/` | Defaults to `/`. Leave it alone. |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID` | no | | Defaults in `src/config/firebase.ts` point at the current Firebase project. Set all seven to use another one. |
| `VITE_FIREBASE_VAPID_KEY` | no | | Web push. Without it, push is off. |
| `VITE_SENTRY_DSN` | no | | A separate Sentry project from the API's. |
| `VITE_SUPPORT_PHONE`, `VITE_SUPPORT_EMAIL` | no | | Where a suspended person can reach support. |
| `RAILWAY_GIT_COMMIT_SHA` | automatic | | Becomes the Sentry release name. |
| `VITE_FIREBASE_AUTH_EMULATOR_HOST` | never | | Dev and test builds only. A production build ignores it. |

`API_ORIGIN` is gone: there is no separate API address any more.

**Production refuses to boot when:**
- a required secret is missing;
- `SITE_HOST` is missing or not a bare apex domain (a scheme, port, path or `www.` is refused);
- the web app is missing from the image (no `index.html` in `SITE_DIR`);
- `DATABASE_URL` connects as a superuser or as a role that owns the tables (the owner URL instead of `localjobs_app`);
- `FRONTEND_URL` or `CORS_ORIGINS` is set but is not https, or has a path or wildcard;
- `PAYMENTS_MOCK=true`;
- `FIREBASE_AUTH_EMULATOR_HOST` is set;
- an enabled notification channel has no configuration;
- some but not all of the three Razorpay settings are present.

A refused boot fails the health check, so Railway keeps the previous deployment serving. The log names the variable that is wrong, never its value.

## Notifications and invoices (Wave 2)

**Delivery channels:** `NOTIFY_CHANNELS` lists the channels to run, for example `whatsapp,fcm,sms` (`console` is for development only). Each one needs its own setup:

- **WhatsApp:**
  - In Meta WhatsApp Cloud API, create approved templates named `lj_<template id>` in `hi` and `en`. Their variables are listed in `src/platform/notify/templates.ts`.
  - Set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID`.
- **SMS:**
  - Register one DLT-approved MSG91 flow whose single variable `var1` carries the message.
  - Set `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID`.
- **Push:**
  - Uses the existing `FIREBASE_SERVICE_ACCOUNT`.
  - Create the Web Push key pair in Firebase console (Cloud Messaging) and set `VITE_FIREBASE_VAPID_KEY` on `app` (a build variable, so redeploy).

**Invoices:**
- Set `SELLER_LEGAL_NAME`, `SELLER_GSTIN`, `SELLER_ADDRESS` and `SELLER_STATE`. The state decides CGST+SGST (buyer in the same state) or IGST.
- A chartered accountant should confirm the invoice wording before launch.

## First production deploy with a custom domain

Do this on staging first with a staging domain (for example `staging.<domain>`, with `SITE_HOST=staging.<domain>`), then repeat for production. Allow for DNS to take up to an hour.

### 1. Create the project and the database

1. Create the Railway project and add the **PostgreSQL 16** plugin. Turn on scheduled backups.
2. Note its owner URL; this is `MIGRATION_DATABASE_URL`.
3. Create the least-privilege role, as the owner:
   ```
   psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f local-jobs-backend/db/ops/create_app_role.sql
   ```
   Then set its password from a password manager: `ALTER ROLE localjobs_app WITH LOGIN PASSWORD '…'`.
   - On `app`, set `DATABASE_URL` by hand to `postgresql://localjobs_app:<that password>@postgres.railway.internal:5432/railway`. Take the host, port and database name from the Postgres service's `PGHOST`, `PGPORT` and `PGDATABASE`.
   - Don't use the `${{Postgres.DATABASE_URL}}` reference Railway suggests: that is the owner. Production refuses to boot on it, and the log says `DATABASE_URL connects as "postgres", a superuser`.
   - Put the owner URL in `MIGRATION_DATABASE_URL`. The database is still empty here, so this only creates the role; you run the same script again in step 5, after the first migrate, and after any later migration that adds tables or functions. It is safe to re-run.

### 2. Create the app service

Create **one** service from the GitHub repository. Leave **Root directory** empty (the repo root) and keep the default config file path `railway.json`. Railway then builds the repo-root `Dockerfile`. Don't create separate `api`, `worker` or `web` services.

### 3. Attach the domains first, so you know the addresses

Domains are attached before the first deploy because the variables below need them, and because DNS takes time.

1. In `app` → Settings → Networking → Custom Domain, add **`<domain>`**, then add **`www.<domain>`**.
2. Railway shows a DNS target for each. Create these records at your registrar:

   | Host | Type | Value |
   |---|---|---|
   | `www` | CNAME | the target Railway shows for `www.<domain>` |
   | `@` (the apex) | ALIAS, ANAME or flattened CNAME | the target Railway shows for `<domain>` |
   | `_railway-verify…` | TXT | whatever Railway shows, if it asks for one |

   A plain CNAME is not allowed at the apex by the DNS standard. Registrars that support ALIAS/ANAME or "CNAME flattening" (Cloudflare, Namecheap, GoDaddy and others) take the same target; if yours does not, move DNS hosting to one that does (Cloudflare is free). If you use Cloudflare, set these records to "DNS only" (grey cloud) so that Railway can issue the certificate.
3. Wait until Railway shows each domain as active. Railway issues and renews TLS certificates by itself.
4. Check: `dig +short www.<domain>` and `dig +short <domain>`.

### 4. Set the variables

**Fastest way:** open `app` → Variables → Raw Editor, paste [`railway.env.example`](railway.env.example) and replace every `CHANGE_ME`. Both the build and the server refuse a value that still says `CHANGE_ME`, so nothing half-filled can go live.

Set every required variable in "Variables" on `app`, with the real address:

- `SITE_HOST=<domain>` and `VITE_SITE_URL=https://<domain>`;
- `DATABASE_URL` (the `localjobs_app` role, set by hand) and `MIGRATION_DATABASE_URL` (the owner role, `?sslmode=require`) from step 1.

Leave `VITE_API_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `SITE_DIR` and `RUN_WORKER` unset. The Razorpay variables can wait: the platform launches with payments off (see step 9).

### 5. Deploy

1. **Deploy `app`.**
   - Railway builds the image. The web build fails with a message if `VITE_SITE_URL` is missing.
   - The pre-deploy step runs `npm run db:migrate` inside the new image and applies every migration. On production with existing data, the Aadhaar mask migration stops until you approve it (`db/ops/MIGRATE_FROM_SUPABASE.md`, step 9).
   - Then the health check `/health` must pass. If the boot fails, the log names the variable that is missing or invalid, never its value.
   - The log shows "API listening" and then "scheduler started": the worker runs in the same process.
2. **Run `create_app_role.sql` again** (the command in step 1). The tables exist now, and this second run is what makes the credit ledger and the admin log append-only for the app. Check it: `psql "$MIGRATION_DATABASE_URL" -tAc "select has_table_privilege('localjobs_app', 'credit_ledger', 'UPDATE')"` must print `f`.

### 6. Make the first admin

Use a phone number that will never be a worker or employer account.

1. Sign in at `https://<domain>` with a phone OTP, choose **"I want a job"** (मुझे काम चाहिए), and finish the short sign-up form (your name and the terms are enough). Submitting that form is what creates your account row; signing in alone does not.
2. With the owner URL, run this in one go (`<10 digits>` is the number without +91):
   ```sql
   BEGIN;
   UPDATE users SET role = 'admin' WHERE phone = '<10 digits>';
   DELETE FROM worker_profiles WHERE user_id = (SELECT id FROM users WHERE phone = '<10 digits>' AND role = 'admin');
   INSERT INTO admin_roles (user_id, role) SELECT id, 'super_admin' FROM users WHERE phone = '<10 digits>' AND role = 'admin';
   COMMIT;
   ```
   The `UPDATE` must report `UPDATE 1` and the `INSERT` `INSERT 0 1`; if not, the account row does not exist yet (go back to step 1). `users.role = 'admin'` only opens the admin console: without the `admin_roles` row every admin page answers "You do not have access". The `DELETE` removes the worker profile that step 1 created, so you do not show up in the workers count or the verification queue.
3. Open `https://<domain>/admin` (reload if it was already open). The console shows every section, including Payments.
4. Later admins get a narrower role the same way, with `'moderator'` or `'support'` in the `INSERT` (permissions in `modules/admin/permissions.ts`).

### 7. Firebase

Phone sign-in only works on domains that Firebase trusts.

1. Firebase console → Authentication → Settings → **Authorized domains**: add `<domain>` and `www.<domain>`. `localhost` can stay on staging only. Without this, the OTP step fails with `auth/unauthorized-domain`.
2. Google Cloud → Credentials → the Firebase web API key: add HTTP referrers `https://<domain>/*` and `https://www.<domain>/*`.
3. reCAPTCHA: the OTP step uses Firebase's reCAPTCHA. It is tied to the authorised domains above, so nothing else needs registering. If you enable App Check with reCAPTCHA Enterprise, add `<domain>` to that key's allowed domains, and monitor before you enforce it.
4. SMS region policy: India only.
5. `www.<domain>` redirects to the apex before the app loads, so people only ever sign in on `<domain>`; keep `www` on the list for the redirect's sake and for old links.

### 8. Verify

Run the read-only smoke test from any machine:

```
integration/scripts/smoke-prod.sh https://<domain>
```

It checks:
- `/health` and `/ready`;
- that an unknown `/api` path is a JSON 404, and that a foreign origin gets no CORS;
- the security headers and the CSP (`connect-src 'self'`);
- that a deep link returns the app shell;
- the caching rules: immutable `/assets`, a `no-store` 404 for a missing asset, `no-cache` for the shell and `sw.js`;
- that a byte range of the landing video is served;
- that `robots.txt` and `sitemap.xml` are on the right domain;
- the `www` redirect, and `GET /api/billing/status`.

It exits non-zero if anything fails. Then, by hand:

1. `https://www.<domain>/terms?x=1` lands on `https://<domain>/terms?x=1` (308).
2. Sign in by phone OTP on `https://<domain>`, in Hindi.
3. View source on the home page: the canonical and `og:url` are `https://<domain>/`, with no other domain anywhere.
4. In the browser's network tab, API calls go to `https://<domain>/api/...`, with no CSP errors.
5. Install the app to the home screen on a phone; it opens at the root.

### 9. Razorpay (when you decide to charge)

Employer payments are **off** after the first deploy, and the app is free to use. Nothing about Razorpay blocks the launch. When you are ready:

1. Razorpay dashboard → Settings → Webhooks → add `https://<domain>/api/payments/webhook`.
   - Events to subscribe: `payment.captured`, `payment.failed`, `order.paid`, `subscription.charged`. Other events are acknowledged and ignored.
   - Set the webhook secret; it is the value of `RAZORPAY_WEBHOOK_SECRET`.
2. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (live keys) and `RAZORPAY_WEBHOOK_SECRET` on `app`, and redeploy it.
3. Admin console → Payments: the Razorpay readiness panel must show green. Then switch employer payments on.
4. Make one real low-amount purchase and check the credits, the ledger and the invoice PDF.

Razorpay will not activate live keys until its checks of the public website pass. The Terms, Privacy, Refund and Cancellation and Grievance pages are public at `/terms`, `/privacy`, `/refund-policy` and `/grievance`; fill in the `[PLACEHOLDERS]` first (OWNER_CHECKLIST §5).

## Moving from three services (`api`, `worker`, `web`) to one

Only for an environment that was deployed before wave 4:

1. Create `app` as in steps 2 and 4. Copy the variables from the old `api` (they cover the worker's too) and the `VITE_*` ones from `web`. Add `SITE_HOST`, and drop `API_ORIGIN`, `VITE_API_URL`, `FRONTEND_URL` and `CORS_ORIGINS`.
2. Deploy `app` on its generated Railway address and run the smoke test against that address with `SMOKE_WWW=0`.
3. Scale `worker` to zero, so the scheduler runs only in `app`.
4. Move `<domain>` and `www.<domain>` from `web` to `app` (remove them there, add them here).
5. **Keep `api.<domain>` for a while: move it from `api` to `app` as well.** Phones that installed the old app still have a cached copy that calls `https://api.<domain>` until they load the new version. `app` answers there too, and it allows `https://<domain>` by default. Remove `api.<domain>` after a few weeks, once the logs show no more traffic on it.
6. Point the Razorpay webhook at `https://<domain>/api/payments/webhook`, if it is set.
7. Delete `api`, `worker` and `web`.

## Moving data from Supabase (production, once)

Follow `local-jobs-backend/db/ops/MIGRATE_FROM_SUPABASE.md`:
1. Rehearse with `db/ops/rehearse.sh`.
2. Run it against staging from a copy of the dump.
3. Then run it in the production window.

## Routine deploys

1. Merge to `main` with CI green: typecheck, tests on PostgreSQL 16, `db:test`, lint, unit tests, build, smoke e2e.
2. Deploy staging, then sign in and run one flow by hand.
3. Promote to production.
4. Watch Sentry (API and web projects), the `app` logs and `/ready` for 15 minutes.
   - Old browser tabs that ask for a file this deploy removed reload once onto the new build by themselves. That is expected and is not reported.

**Migrations are forward-only in production.** A migration must be safe to run against the previous version of the code: add first, backfill, switch the code, and drop in a later release.

## Rollback

| What broke | What to do |
|---|---|
| Code | Redeploy the previous deployment of `app` in Railway. Site, API and worker roll back together. |
| A migration | Don't run `down` in production. Fix forward with a new migration. If data is damaged, restore from the Railway backup taken before the deploy (see INCIDENTS.md). |
| A wrong `VITE_*` build variable | Fix the variable and redeploy `app`; build variables only change on a rebuild. Roll back to the previous deployment in the meantime. |
| A wrong `SITE_HOST` (or `FRONTEND_URL`/`CORS_ORIGINS`) | The app will not boot, so Railway keeps the previous healthy deployment serving. Fix the variable. |
| A domain attached to the wrong service | Remove it from that service's Networking and add it to `app`. Existing certificates are not affected. |
| Charging went on too early | Admin console → Payments → switch employer payments off. It takes effect at once; orders already started still settle. No deploy is needed. |

## Backups

- Railway scheduled backups: daily, kept for at least 7 days.
- Before any risky migration, take a manual backup.
- Optionally, add a weekly `pg_dump -Fc` to off-site storage.
- Do a restore drill into staging once a quarter.
