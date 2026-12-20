import { defineConfig } from '@playwright/test';

/**
 * S3 screenshot run (no real backend or Firebase): builds the harness in
 * e2e/screens/vite.screens.config.ts, serves it with `vite preview`, and writes PNGs to
 * SHOTS_DIR (default: ../../_artifacts/s3-shots).
 *   npx playwright test -c playwright.screens.config.ts
 */
export default defineConfig({
  testDir: './e2e/screens',
  outputDir: './node_modules/.cache/s3-screens-results',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4178/local-job-portal/',
    serviceWorkers: 'block',
    locale: 'en-IN',
  },
  webServer: {
    command:
      'VITE_BASE_PATH=/local-job-portal/ npx vite build --mode screens --config e2e/screens/vite.screens.config.ts && VITE_BASE_PATH=/local-job-portal/ npx vite preview --mode screens --config e2e/screens/vite.screens.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:4178/local-job-portal/',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
