# LocalJobs

LocalJobs is a hyperlocal hiring app for blue-collar work in India's Tier 2 and Tier 3 cities. It is Hindi-first and works on cheap phones.
- **Workers** find verified jobs near them and apply in a few taps.
- **Employers** post jobs, see applicants and schedule interviews.

| Package | What it is | Docs |
|---|---|---|
| [`local-jobs-platform/`](local-jobs-platform/) | React 19 + Vite PWA (the landing page and the app) | [README](local-jobs-platform/README.md) |
| [`local-jobs-backend/`](local-jobs-backend/) | Express + TypeScript API on Railway PostgreSQL 16 | [README](local-jobs-backend/README.md), [db/README](local-jobs-backend/db/README.md) |

## Architecture in one paragraph

- **Sign-in:** the app signs users in with Firebase phone OTP and exchanges the Firebase token for the API's own short-lived JWT plus a refresh token.
- **API:** the API is a modular monolith (`modules/<domain>/{routes,controller,service,repository,schemas}`). It talks to PostgreSQL 16 through Kysely, using types generated from the schema. Money and state changes go through SQL functions (`apply_payment`, `spend_credit`, `apply_to_job`, …), so they are atomic and idempotent.
- **Migrations:** schema changes are plain SQL migrations run by dbmate before each deploy.
- **Storage and payments:** KYC documents are private on Cloudinary and served only through short-lived signed URLs. Payments go through Razorpay; the price is always set on the server, and verification is idempotent.

## Local development

Requires Node 22 and Docker.

```bash
# Database
docker run -d --name localjobs-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16

# API (see local-jobs-backend/README.md for every variable)
cd local-jobs-backend && npm ci && cp .env.example .env
npm run db:migrate && npm run dev

# App
cd ../local-jobs-platform && npm ci && cp .env.example .env.local
npm run dev
```

## Quality gates (CI runs these on every pull request)

| Package | Command | What it proves |
|---|---|---|
| backend | `npm run typecheck && npm run build && npm test` | Types; the authorization matrix and behaviour tests on a real PostgreSQL 16 (Testcontainers) |
| backend | `npm run db:test` | Migrations apply, re-run, grant least privilege, pass the smoke tests and roll back |
| platform | `npm run lint && npm test && npm run build` | Lint, unit tests, typecheck and the production build |
| platform | `npx playwright test --project=smoke` | Mocked-API smoke flows on a production build |
| platform | `E2E_FIREBASE_EMULATOR=1 npx playwright test --project=auth` | Real OTP sign-in against the Firebase Auth emulator, the API and PostgreSQL |

## Rules of the road

- The public site (landing page, city and work listing pages, public job pages) follows the same UX and copy rules as the app. Its copy is bundled in `features/landing/strings.ts`, so the first screen never waits for a dictionary download. Every number and promise on it must be true: no invented counts, reviews or verification claims.
- No secrets in the repo. Production refuses to boot without its required secrets, and rejects mock payments and the auth emulator.
- Design and engineering standards: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/UX_PRINCIPLES.md](docs/UX_PRINCIPLES.md), [docs/CONTRACTS.md](docs/CONTRACTS.md).
- Legacy SQL scripts are kept for reference only, in [`archive/sql/`](archive/sql/). Never run them.
