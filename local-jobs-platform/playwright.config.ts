import { defineConfig, devices } from '@playwright/test';

// The product serves at `/`; the suites keep a sub-path so they also cover the base-path handling.
const BASE = '/local-job-portal/';
// Ports are overridable so parallel worktrees can run the suites side by side.
const SMOKE_PORT = Number(process.env.E2E_SMOKE_PORT ?? 4174);
const AUTH_PORT = Number(process.env.E2E_AUTH_PORT ?? 4173);
const smokeURL = `http://127.0.0.1:${SMOKE_PORT}${BASE}`;
const authURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${AUTH_PORT}${BASE}`;

/**
 * Two suites:
 * - smoke (e2e/smoke.spec.ts): a production-style build served by `vite preview`. The API origin is the
 *   fake http://api.test, answered by route interception; every other outside request is aborted.
 * - auth (e2e/auth.spec.ts): the real phone-OTP flow, skipped unless E2E_FIREBASE_TEST_PHONE or
 *   E2E_FIREBASE_EMULATOR=1 is set (CONTRACTS §6 A13). It runs against E2E_BASE_URL, or a local Vite
 *   dev server (dev, so the emulator guard allows the emulator).
 * e2e/screens is the screenshot harness for the auth screens, not a test suite.
 */
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/screens/**'],
  retries: 0,
  reporter: [['list']],
  use: { serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'smoke',
      // Feature specs (mocked API) live in e2e/features/; screenshots go to _artifacts.
      testMatch: ['smoke.spec.ts', 'features/**/*.spec.ts'],
      fullyParallel: true,
      use: { ...devices['Pixel 7'], baseURL: smokeURL, locale: 'en-IN', timezoneId: 'Asia/Kolkata' },
    },
    {
      name: 'auth',
      testMatch: 'auth.spec.ts',
      fullyParallel: false,
      use: { baseURL: authURL },
    },
  ],
  webServer: [
    {
      command: `VITE_BASE_PATH=${BASE} VITE_API_URL=http://api.test npx vite build --mode e2e --outDir dist-e2e && VITE_BASE_PATH=${BASE} npx vite preview --outDir dist-e2e --port ${SMOKE_PORT} --strictPort --host 127.0.0.1`,
      url: smokeURL,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    ...(process.env.E2E_BASE_URL
      ? []
      : [{ command: `VITE_BASE_PATH=${BASE} npx vite --host 127.0.0.1 --port ${AUTH_PORT} --strictPort`, url: authURL, reuseExistingServer: true, timeout: 120_000 }]),
  ],
});
