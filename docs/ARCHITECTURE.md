# LocalJobs architecture: HLD, LLD and engineering standards

**This document is binding for every stream and wave.** If code and this document disagree, the code is wrong. If this document is wrong, tell the supervisor; don't route around it.

---

## 1. HLD: system context

```
 Android phone (Chrome / PWA)            Employer (phone or desktop)
            │  HTTPS                                 │
            ▼                                        ▼
  ┌──────────────────────────── SPA (React 19 + Vite) on a static CDN ─────────────────────┐
  │ features/* (pages, hooks) → shared/ui (design system) → shared/lib/api (one client)    │
  └──────────────────────────────────────┬────────────────────────────────────────────────┘
                                         │ JSON over HTTPS, Bearer access token (15 min)
                                         ▼
  ┌──────────────── API (Express, Node 22, TypeScript) on Railway: process "api" ───────────┐
  │ modules/<domain>: routes → controller → service → repository (Kysely)                  │
  │ platform/: config · http (errors, validate, rate limit) · auth · logger · db (pg pool) │
  │            notify (WhatsApp / FCM / SMS adapters) · storage (Cloudinary) · payments    │
  └───────┬───────────────────────┬───────────────────────┬────────────────────────────────┘
          │ DATABASE_URL (pg)     │ verify ID token       │ orders / webhooks
          ▼                       ▼                       ▼
  Railway PostgreSQL 16     Firebase Auth            Razorpay
  (private network; app     (phone OTP only)
   role = DML + EXECUTE;
   invariants in SQL functions; migrations by dbmate in the pre-deploy step)
          ▲
          │ same codebase, process "worker" (node-cron + job_runs claim)
  scheduled jobs: expiry, monthly grants, reminders, alert digests, purges, notification fan-out
```

**Principles**

1. **Invariants live in the database.** Money, credits, applications and status vocabularies are enforced by constraints and SQL functions, not by app-level read-modify-write.
2. **The API is the only database client.** The database is **Railway PostgreSQL 16**, reached over Railway's private network with `DATABASE_URL`. No Supabase, now or in future. No PostgREST, and no browser access to the DB.
3. **Identity is a Firebase phone OTP exchanged for app tokens:** a 15-minute access token and a 30-day refresh token. Roles live only in the DB; the client never chooses `admin`.
4. **Every third-party provider sits behind an interface in `platform/`,** with a `console` or `mock` implementation for dev and tests. A provider is chosen by env; missing production config means the server refuses to boot (fail closed).
5. **Side effects are asynchronous:** notifications and digests go through the worker or an in-process queue, never inline in a request when they can fail independently.

**Core flows** (sequence diagrams are kept in the module READMEs as they're built)

- **Login:** phone → Firebase OTP → `POST /firebase-auth/verify` → (new user) role → quick profile → `register/*` → tokens.
- **Apply:** worker → `POST /workers/jobs/:id/apply` → `apply_to_job` RPC (one transaction) → event `application.created` → notify the employer.
- **Unlock contact:** employer → `POST /unlocks` → `spend_credit` (idempotent per employer and worker) → reveal phone and WhatsApp link → notify the worker.
- **Pay:** create-order (server price) → Razorpay checkout → `/payments/verify` (signature) → `apply_payment` RPC (idempotent; activates a plan). The webhook is the backstop.

## 2. LLD: backend

```
local-jobs-backend/src/
  app.ts                 wiring only: middleware order, module routers, error handler
  server.ts              starts the API (process "api")
  worker.ts              starts the scheduler (process "worker"); loads jobs/*.job.ts
  platform/
    config.ts            zod-validated env; fail closed in production
    http/                AppError, errorHandler, validate(schema), respond helpers, rateLimits
    auth/                authenticate, requireRole, token service
    db/                  the single pg Pool + Kysely instance (db.ts) and generated types
                         (database.types.ts, produced by kysely-codegen from the migrated schema;
                         owned by the DB stream). Maps pg errors: P0001 → the RAISE code,
                         23505 → CONFLICT, 23503 / 23514 → VALIDATION_ERROR.
    logger.ts            pino with request id; redaction for phone, token and authorization
    notify/              Notifier interface + whatsapp | fcm | sms | console adapters + templates
    storage/             Cloudinary: public media + authenticated private docs + signed URLs
    payments/            Razorpay gateway interface + mock
  modules/<domain>/      auth, workers, employers, jobs, applications, interviews, unlocks,
                         payments, subscriptions, notifications, reports, reviews, admin, public
    routes.ts            path + middleware + controller method. Nothing else.
    controller.ts        HTTP ↔ service: parse validated input, call the service, respond. No DB.
    service.ts           business rules, authorisation/ownership checks, orchestration. No req/res.
    repository.ts        the ONLY place that calls the DB for this domain. Kysely query builder
                         with explicit column lists and real JOINs (no N+1). SQL functions via
                         sql`select fn(...)`. db.transaction() for multi-step writes.
    schemas.ts           zod request schemas; types are inferred from them (z.infer).
    *.test.ts            behaviour tests at the service and route level
  domain/constants.ts    status enums mirroring the DB CHECKs, error codes, limits
  jobs/<name>.job.ts     export { name, schedule, run(ctx) }; idempotent through job_runs
local-jobs-backend/db/   migrations/*.sql (dbmate: -- migrate:up / -- migrate:down), seed.sql,
                         tests/*.sql (assertion smoke tests), ops/ (app role, Supabase→Railway
                         data move), README.md
```

**Database and testing**
- Migrations are plain SQL and run by **dbmate** (`dbmate up` in Railway's pre-deploy command). They are forward-only in production; `down` sections exist for local use.
- Tests that touch data run against a **real PostgreSQL 16**. Use `@testcontainers/postgresql` with migrations applied in global setup. Mock only the external providers (Firebase, Cloudinary, Razorpay, notify). No fake DB clients.
- Postgres features: core types and functions only, plus `pg_trgm`. `gen_random_uuid()` (core) instead of `uuid-ossp`. No PostGIS, no Supabase roles, no RLS (nothing outside the API can reach the DB).

**Rules**

- An error is `throw new AppError(code, httpStatus, safeMessage)`. The central handler maps it to `{ success: false, error, code, errors? }`. Don't catch just to log and rethrow, and never swallow.
- Ownership and authorisation are checked in the **service**, so every entry point (HTTP, jobs) gets them.
- Responses always use explicit DTOs. Never return a DB row as is. Never `select('*')` on user-facing reads.
- Pagination is `?page&limit` (limit ≤ 50) → `{ data, pagination: { page, limit, total, totalPages } }`, the same everywhere.
- Time is stored in UTC and converted to IST only for display or scheduling (reminders, the daily limit if the product wants an IST day).
- Money: INR amounts are stored as integer **paise** in new tables; legacy rupee columns are converted at the repository edge.
- There is one logger, one config, one DB client, one error type and one validation library (zod). No second variant of any of them.

## 3. LLD: frontend

```
local-jobs-platform/src/
  app/                   App.tsx, route table (lazy), providers (QueryClient, i18n, toaster)
  shared/
    ui/                  design system: Button, Input, Select, Chip, Card, Modal, ConfirmDialog,
                         PageHeader, StatusBadge, EmptyState, ErrorState, Skeleton, BottomSheet
    lib/                 api client (single axios instance), format (INR, salary, distance,
                         relative time in hi/en), i18n (t), analytics (track), env
    hooks/               useOnline, useDebounce, useMediaQuery …
  features/<domain>/     auth, jobs, applications, employer, interviews, unlocks, payments,
                         notifications, profile, admin, reports, legal
    api.ts               React Query hooks for this domain (the only place that calls the client)
    components/          domain components (JobCard, SalaryLine, ApplicantRow …)
    pages/               route components, kept thin and composed from components
    strings.en.ts, strings.hi.ts   this feature's copy, one file per language; picked up by import.meta.glob (utils/stringModules.ts), no registration
  store/                 authStore, appStore (zustand), client state only
  pages/, components/    legacy locations; migrated into features/ and shared/ in Wave 2
```

**Rules**

- Server state comes only from React Query hooks in `features/*/api.ts`. There is no `useEffect` fetching and no raw `fetch`.
- UI is built only from `shared/ui`. If a primitive is missing, extend `shared/ui` (through its owner) instead of styling a one-off.
- Every user-facing string goes through `t()`, with EN and HI written together. Never concatenate translated fragments.
- Number, money, distance and date formatting go only through `shared/lib/format`.
- Colours come only from Tailwind tokens (`primary-*`, the semantic set). No hex values in components.
- A page file should stay under about 250 lines. Split it into feature components.

## 4. Engineering standards (anti-slop)

1. **Search before you write.** Before creating a component, hook, util, type or endpoint, grep for an existing one. Extend it; never build a parallel implementation. The supervisor runs a duplication scan (`jscpd`) at integration and rejects copied blocks.
2. **One way to do each thing:** one API client, one error shape, one validator, one toast, one modal, one i18n mechanism, one logger, one formatter per concept.
3. **No speculative abstraction.** No factory for one implementation, no wrapper around a wrapper, no options nobody passes. Abstractions are justified by a second real use or by a provider boundary (§1 principle 4).
4. **Comments say why, not what.** No narrating comments, no banners, no commented-out code, no emoji in logs.
5. **Small units:** functions of about 40 lines or fewer, files of about 300 lines or fewer, one responsibility each. A name that needs "And" means you should split it.
6. **Types come from one source:** zod schemas on the backend and API types in `features/*/api.ts` on the frontend. Don't redeclare the same shape in three places.
7. **Tests prove behaviour:** authorisation, money, state transitions and user-visible states. No snapshot dumps and no tests of mocks.
8. **No dead code, no TODO without an owner and reason, no `any`** (use `unknown` and narrow it).
9. **Naming:** TypeScript is camelCase; DB columns and API JSON stay snake_case (the existing contract); React components are PascalCase; files are kebab-case or PascalCase for components, matching their neighbours.
10. **Consistency beats preference.** If the codebase already does something one way, follow it even if you'd do it differently, unless this document says otherwise.
