/**
 * Setup for every test file (unit and database projects).
 *
 * - Dummy env only. The real `.env` is never read: `dotenv` is mocked to a no-op.
 * - Only external providers are mocked: Firebase Admin, Cloudinary, Tesseract and Razorpay.
 * - Outbound HTTP is blocked except loopback, so a missed mock fails loudly instead of
 *   reaching a real system.
 */
import http from 'node:http';
import https from 'node:https';
import { vi } from 'vitest';

const FAKE_SERVICE_ACCOUNT = JSON.stringify({
  project_id: 'test-project',
  client_email: 'test@test-project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nnot-a-real-key\n-----END PRIVATE KEY-----\n',
});

const env: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '0',
  FRONTEND_URL: 'http://localhost:5173',
  // Unit tests never connect; the database project replaces this with a real test database.
  DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
  JWT_SECRET: 'test-access-secret-0123456789abcdef0123456789',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789abcdef01234567',
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-cloudinary-key',
  CLOUDINARY_API_SECRET: 'test-cloudinary-secret',
  FIREBASE_PROJECT_ID: 'test-project',
  FIREBASE_SERVICE_ACCOUNT: FAKE_SERVICE_ACCOUNT,
  PAYMENTS_MOCK: 'true',
  RAZORPAY_WEBHOOK_SECRET: 'test-webhook-secret',
  LOG_LEVEL: 'silent',
  // Generous limits so the matrix never trips them; rate-limit tests lower them explicitly.
  RATE_LIMIT_GLOBAL_PER_MIN: '1000000',
  RATE_LIMIT_WRITE_PER_MIN: '1000000',
  RATE_LIMIT_AUTH_PER_15MIN: '1000000',
  RATE_LIMIT_AUTH_IP_PER_15MIN: '1000000',
  RATE_LIMIT_REFRESH_PER_15MIN: '1000000',
};
for (const [key, value] of Object.entries(env)) process.env[key] = value;
for (const key of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'SENTRY_DSN', 'FIREBASE_AUTH_EMULATOR_HOST']) {
  delete process.env[key];
}

// ---- block outbound HTTP (loopback only) ----
const isLoopback = (host?: string | null) =>
  !host || ['127.0.0.1', 'localhost', '::1', '[::1]', '::ffff:127.0.0.1'].includes(String(host).replace(/:\d+$/, ''));

function guardHost(args: unknown[]): void {
  const first = args[0];
  let host: string | undefined;
  if (typeof first === 'string' || first instanceof URL) host = new URL(String(first)).hostname;
  else if (first && typeof first === 'object') {
    const options = first as { hostname?: string; host?: string };
    host = options.hostname ?? options.host;
  }
  if (!isLoopback(host)) throw new Error(`Outbound network is disabled in tests (attempted host: ${host})`);
}
for (const mod of [http, https]) {
  const target = mod as unknown as Record<'request' | 'get', (...args: unknown[]) => unknown>;
  for (const method of ['request', 'get'] as const) {
    const original = target[method];
    target[method] = function guarded(this: unknown, ...args: unknown[]) {
      guardHost(args);
      return original.apply(this, args);
    };
  }
}
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  if (!isLoopback(url.hostname)) throw new Error(`Outbound network is disabled in tests (attempted host: ${url.hostname})`);
  return originalFetch(input, init);
}) as typeof fetch;

// ---- external providers ----
vi.mock('dotenv', () => {
  const config = () => ({ parsed: {} });
  return { default: { config }, config };
});
vi.mock('firebase-admin', async () => ({ default: (await import('./helpers/mocks')).firebaseAdminMock }));
vi.mock('cloudinary', async () => ({ v2: (await import('./helpers/mocks')).cloudinaryMock }));
vi.mock('tesseract.js', async () => ({ default: (await import('./helpers/mocks')).tesseractMock }));
vi.mock('razorpay', async () => ({ default: (await import('./helpers/mocks')).FakeRazorpay }));
