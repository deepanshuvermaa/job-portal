# LocalJobs app

React 19 + Vite 7 + Tailwind 3 PWA. It holds the public site (landing page, city and work listing pages, public job pages) and the signed-in app for workers, employers and admins.

## Run

```bash
npm ci
cp .env.example .env.local
npm run dev
```

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | Optional. Leave it unset in production: the API is served from the app's own origin (`/api`). Set it only to point a build at an API on another origin. `vite dev` defaults to `http://localhost:5000`. |
| `VITE_BASE_PATH` | Path the app is served under. Default `/`, which is right on Railway. |
| `VITE_SITE_URL` | The public address, for example `https://example.com`. A production build fails without it. It fills the site address in `index.html` (`og:image`, structured data). The API serves `robots.txt`, the sitemaps and each public page's canonical. |
| `VITE_FIREBASE_*` | Optional overrides of the Firebase web config, for example a `demo-*` project with the emulator. |
| `VITE_FIREBASE_AUTH_EMULATOR_HOST` | Dev and test builds only: use the Firebase Auth emulator. |

## Layout

```
src/
  shared/ui/        the design system: Button, ButtonLink, Input, Select, Chip, Modal, ConfirmDialog,
                    PageHeader, StatusBadge, EmptyState, ErrorState, Skeleton. Use these, don't fork them.
  shared/lib/       cn (clsx + tailwind-merge), format (₹, dates, IST), apiError, queryClient, i18n, routes
  features/<name>/  api.ts (React Query hooks), components/, strings.ts (EN + HI), pages
  pages/            route screens that are not yet inside a feature
  services/api.ts   the single HTTP client (token refresh, suspended-session handling)
  utils/translations.ts + stringModules.ts   the string registry; tests enforce EN/HI parity
```

**Rules:**
- **Strings:** every string goes through `t()`, with Hindi in Devanagari.
- **Data:** server data goes through React Query.
- **Dialogs:** no `alert` or `confirm`; use toasts and `useConfirm`.
- **Status colours:** come only from `StatusBadge`.
- **Design rules:** see [`docs/UX_PRINCIPLES.md`](../docs/UX_PRINCIPLES.md).

## Checks

```bash
npm run lint && npm test && npm run build                         # lint, unit tests, typecheck + build
npx playwright test --project=smoke                               # mocked-API smoke flows on a production build
E2E_FIREBASE_EMULATOR=1 npx playwright test --project=auth        # real OTP flow (emulator, API, PostgreSQL)
npx playwright test -c playwright.screens.config.ts               # auth screenshots (EN/HI, 390 and 1440)
```

**Landing pixel diff (optional).** For a refactor that must not change how the landing page looks, compare screenshots of a build before and after:

```bash
node scripts/landing-guard.mjs shoot dist <outDir> 3 /   # the base path the dist was built with
node scripts/landing-guard.mjs compare <beforeDir> <outDir>       # must print RESULT: PASS (pixel-identical)
```

## Deploy

**Railway** (one service, built from the repo-root `Dockerfile` and `railway.json`): the image builds this app with `VITE_BASE_PATH=/` and copies `dist/` into the API image, where `local-jobs-backend/src/platform/http/site.ts` serves it on the same origin as `/api`, with the security headers, the CSP, immutable caching for `/assets/*` and a fallback to the app shell for deep links. `SITE_HOST` (the bare apex domain) is an API variable; `www.<domain>` redirects to it. Full steps are in [`docs/runbooks/DEPLOY.md`](../docs/runbooks/DEPLOY.md).

**Current Apache host** (until the cutover): run `VITE_API_URL=https://<api-host> VITE_SITE_URL=https://<domain> VITE_BASE_PATH=/<sub-path>/ npm run build` and upload `dist/`. `public/.htaccess` carries the same headers; update its `connect-src` if the API host changes.

The service worker never handles `/api`, `/health` or `/ready`, and it shows a "new version" prompt after each deploy.
