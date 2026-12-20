# LocalJobs API

Express + TypeScript API for the LocalJobs hiring platform. The binding design is in
`docs/workstreams/ARCHITECTURE.md` (§2 backend LLD).

## Stack

- Node 22, Express 4, TypeScript (strict).
- **Railway PostgreSQL 16**, accessed through `pg` and **Kysely**. Types are generated into
  `src/platform/db/database.types.ts`. Migrations are plain SQL run by dbmate from `db/`.
- Firebase phone OTP, exchanged for app JWTs: a 15-minute access token and a 30-day refresh token.
- Cloudinary for uploads. KYC documents are private and served only through signed URLs.
- Razorpay for payments, with an explicit mock for local development.
- zod validation, pino logging with request ids, optional Sentry.

## Run locally

```bash
npm ci
cp .env.example .env    # fill the minimal set: DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET, FIREBASE_PROJECT_ID
npm run db:migrate      # applies db/migrations to DATABASE_URL (see db/README.md)
npm run dev
```

- Cloudinary and Razorpay are optional in development. Without them, uploads and payments
  return 503, or set `PAYMENTS_MOCK=true` for fake orders.
- Set `FIREBASE_AUTH_EMULATOR_HOST` to use the Firebase Auth emulator.
- `NODE_ENV=production` refuses to boot when any secret is missing, when mock payments are
  enabled, or when the emulator is configured. Production runs as one service from the repo-root `Dockerfile` (`node dist/server.js`, see `docs/runbooks/DEPLOY.md`).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Hot-reloading API |
| `npm run build` / `npm start` | Compile to `dist/`, then run it |
| `npm test` | All tests: unit, plus database tests on PostgreSQL 16 in Docker |
| `npm run test:unit` | Platform unit tests only; no Docker |
| `npm run typecheck` | Type-check `src` and `test` together |

The database tests need Docker. They start `postgres:16-alpine` with testcontainers, apply the
dbmate migrations from `DB_MIGRATIONS_DIR` (default `db/migrations`) to a template database,
and give each test file its own clone. Only Firebase, Cloudinary, Tesseract and Razorpay are
mocked, and outbound network is blocked during tests.

## Layout

```
src/
  app.ts, server.ts        wiring and process start
  domain/constants.ts      status enums, error codes, limits, pricing
  platform/                config, http (errors, validate, respond, rate limits, upload),
                           auth (tokens, authenticate, Firebase), db (pool + Kysely),
                           logger, storage (Cloudinary), payments (Razorpay), queue, ocr, sentry
  modules/<domain>/        routes → controller → service → repository, plus schemas
test/                      authorization matrix, fixtures, test setup
```

## API conventions

- Success: `{ success: true, data, message? }`.
- Paginated: `{ success: true, data, pagination: { page, limit, total, totalPages } }`, with `limit` capped at 50.
- Error: `{ success: false, error, code, errors? }`. `code` is one of the following, and the UI
  translates by `code`:
  - `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`;
  - `RATE_LIMITED`, `ACCOUNT_SUSPENDED`;
  - `INSUFFICIENT_CREDITS`, `ALREADY_APPLIED`, `DAILY_LIMIT_REACHED`, `JOB_NOT_OPEN`, `PAYMENT_INVALID`;
  - `INTERNAL`.
- `GET /health` is liveness. `GET /ready` also checks the database.
- Every response carries `x-request-id`.
