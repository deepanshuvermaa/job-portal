/**
 * HTTP behaviour that needs no database: error shape, request ids and rate limits.
 */
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { config, loadConfig } from '../config';
import { AppError } from './app-error';
import { errorHandler } from './error-handler';
import { UPLOADS_PER_15_MIN } from './rate-limits';

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

const tokenFor = (userId: string) => jwt.sign({ userId, role: 'worker' }, config.JWT_SECRET, { expiresIn: '15m' });

describe('error responses', () => {
  const app = createApp();

  it('returns 404 NOT_FOUND as JSON for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Route not found', code: 'NOT_FOUND' });
  });

  it('returns 400 VALIDATION_ERROR with field errors for an invalid body', async () => {
    const res = await request(app).post('/api/firebase-auth/verify').send({ role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors.map((e: { path: string }) => e.path)).toEqual(expect.arrayContaining(['firebaseToken', 'role']));
  });

  it('returns 400 VALIDATION_ERROR for malformed JSON', async () => {
    const res = await request(app).post('/api/firebase-auth/verify').set('Content-Type', 'application/json').send('{"broken"');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('never exposes the message of an unexpected error', async () => {
    const probe = express();
    probe.get('/boom', () => {
      throw new Error('relation "users" does not exist at secret_host:5432');
    });
    probe.get('/known', () => {
      throw AppError.conflict('Already exists');
    });
    probe.use(errorHandler);
    const boom = await request(probe).get('/boom');
    expect(boom.status).toBe(500);
    expect(boom.body).toEqual({ success: false, error: 'Something went wrong. Please try again.', code: 'INTERNAL' });
    const known = await request(probe).get('/known');
    expect(known.body).toEqual({ success: false, error: 'Already exists', code: 'CONFLICT' });
  });
});

describe('request ids', () => {
  const app = createApp();

  it('echoes a well-formed x-request-id', async () => {
    const res = await request(app).get('/health').set('x-request-id', 'req-12345678');
    expect(res.headers['x-request-id']).toBe('req-12345678');
  });

  it('replaces a malformed x-request-id with a new UUID', async () => {
    const res = await request(app).get('/health').set('x-request-id', 'bad id with spaces');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('CORS', () => {
  it('answers a preflight for the configured front-end origin only', async () => {
    const app = createApp();
    const preflight = (origin: string) =>
      request(app).options('/api/billing/status').set('Origin', origin).set('Access-Control-Request-Method', 'GET');
    const allowed = await preflight(config.FRONTEND_URL);
    expect(allowed.headers['access-control-allow-origin']).toBe(new URL(config.FRONTEND_URL).origin);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect((await preflight('https://evil.example')).headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('production CORS and headers', () => {
  it('grants only the configured https origins, never localhost, and sends the hardening headers', async () => {
    Object.assign(config, { NODE_ENV: 'production', FRONTEND_URL: 'https://app.example.in', CORS_ORIGINS: 'https://www.example.in' });
    const app = createApp();
    const from = (origin: string) => request(app).get('/health').set('Origin', origin);
    const allowed = await from('https://app.example.in');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.in');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect((await from('https://www.example.in')).headers['access-control-allow-origin']).toBe('https://www.example.in');
    for (const origin of ['http://localhost:5173', 'https://evil.example', 'https://app.example.in.evil.example', 'null']) {
      expect((await from(origin)).headers['access-control-allow-origin']).toBeUndefined();
    }
    const preflight = await request(app).options('/api/auth/me').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(allowed.headers['x-powered-by']).toBeUndefined();
    expect(allowed.headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'strict-transport-security': expect.stringContaining('max-age='),
    });
  });
});

describe('rate limits', () => {
  it('limits /firebase-auth login and register per IP with 429 RATE_LIMITED', async () => {
    Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 2 });
    const app = createApp();
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await request(app).post('/api/firebase-auth/verify').send({})).status);
    expect(statuses).toEqual([400, 400, 429]);
    const limited = await request(app).post('/api/firebase-auth/register/worker').send({});
    expect(limited.body.code).toBe('RATE_LIMITED');
  });

  describe('token refresh behind carrier CGNAT (#17)', () => {
    const refreshToken = (userId: string, secret = config.JWT_REFRESH_SECRET) => jwt.sign({ userId, role: 'worker', tv: 0 }, secret, { expiresIn: '30d' });
    const refreshAs = (app: ReturnType<typeof createApp>, token: string, ip = '100.64.0.1') =>
      request(app).post('/api/firebase-auth/refresh-token').set('X-Forwarded-For', ip).send({ refreshToken: token });

    it('lets many people refresh from one shared IP', async () => {
      Object.assign(config, { RATE_LIMIT_REFRESH_PER_15MIN: 2 });
      const app = createApp();
      const statuses = [];
      for (let i = 0; i < 12; i++) statuses.push((await refreshAs(app, refreshToken(`user-${i}`))).status);
      expect(statuses.filter(s => s === 429)).toEqual([]);
    });

    it('limits one person, whatever IP they come from', async () => {
      Object.assign(config, { RATE_LIMIT_REFRESH_PER_15MIN: 2 });
      const app = createApp();
      const token = refreshToken('user-a');
      expect((await refreshAs(app, token, '100.64.0.1')).status).not.toBe(429);
      expect((await refreshAs(app, token, '100.64.0.2')).status).not.toBe(429);
      const third = await refreshAs(app, token, '100.64.0.3');
      expect(third.status).toBe(429);
      expect(third.body.code).toBe('RATE_LIMITED');
      expect((await refreshAs(app, refreshToken('user-b'), '100.64.0.3')).status).not.toBe(429);
    });

    it('counts a token it cannot verify against the IP, so forged tokens cannot open fresh buckets', async () => {
      Object.assign(config, { RATE_LIMIT_REFRESH_PER_15MIN: 2 });
      const app = createApp();
      const statuses = [];
      for (let i = 0; i < 3; i++) statuses.push((await refreshAs(app, refreshToken(`forged-${i}`, 'wrong-secret'))).status);
      expect(statuses).toEqual([401, 401, 429]);
    });

    it('still caps one IP at 10× the per-person limit', async () => {
      Object.assign(config, { RATE_LIMIT_REFRESH_PER_15MIN: 1 });
      const app = createApp();
      const statuses = [];
      for (let i = 0; i < 11; i++) statuses.push((await refreshAs(app, refreshToken(`user-${i}`))).status);
      expect(statuses.slice(0, 10).every(s => s !== 429)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });

  describe('sign-in behind carrier CGNAT', () => {
    // Shaped like a Firebase ID token; only the claims matter for the limiter key.
    const idToken = (claims: Record<string, string>) => jwt.sign(claims, 'not-the-firebase-key');
    const verifyAs = (app: ReturnType<typeof createApp>, claims: Record<string, string>) =>
      request(app).post('/api/firebase-auth/verify').set('X-Forwarded-For', '100.64.0.1').send({ firebaseToken: idToken(claims) });

    it('lets many different phones sign in from one shared IP', async () => {
      Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 2, RATE_LIMIT_AUTH_IP_PER_15MIN: 100 });
      const app = createApp();
      const statuses = [];
      for (let i = 0; i < 40; i++) statuses.push((await verifyAs(app, { phone_number: `+9198765${String(i).padStart(5, '0')}` })).status);
      expect(statuses.filter(s => s === 429)).toEqual([]);
    });

    it('limits one phone hammering, whatever IP it comes from, and counts register with verify', async () => {
      Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 2, RATE_LIMIT_AUTH_IP_PER_15MIN: 100 });
      const app = createApp();
      const token = idToken({ phone_number: '+919876500001', user_id: 'uid-1' });
      const send = (path: string, ip: string) => request(app).post(path).set('X-Forwarded-For', ip).send({ firebaseToken: token });
      expect((await send('/api/firebase-auth/verify', '100.64.0.1')).status).not.toBe(429);
      expect((await send('/api/firebase-auth/register/worker', '100.64.0.2')).status).not.toBe(429);
      const third = await send('/api/firebase-auth/verify', '100.64.0.3');
      expect(third.status).toBe(429);
      expect(third.body.code).toBe('RATE_LIMITED');
      expect((await verifyAs(app, { phone_number: '+919876500002' })).status).not.toBe(429);
    });

    it('limits password guessing per typed phone, in the same bucket as OTP sign-in for that number', async () => {
      Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 2, RATE_LIMIT_AUTH_IP_PER_15MIN: 100 });
      const app = createApp();
      // No password in the body: the limiter answers before validation, so no database is needed.
      const guess = (phone: string, ip: string) => request(app).post('/api/auth/password/login').set('X-Forwarded-For', ip).send({ phone });
      expect((await guess('9876500001', '100.64.0.1')).status).toBe(400);
      expect((await verifyAs(app, { phone_number: '+919876500001' })).status).not.toBe(429);
      expect((await guess('9876500001', '100.64.0.3')).status).toBe(429);
      expect((await guess('9876500002', '100.64.0.3')).status).toBe(400);
    });

    it('falls back to the uid when the token has no phone', async () => {
      Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 1, RATE_LIMIT_AUTH_IP_PER_15MIN: 100 });
      const app = createApp();
      expect((await verifyAs(app, { user_id: 'uid-a' })).status).not.toBe(429);
      expect((await verifyAs(app, { user_id: 'uid-a' })).status).toBe(429);
      expect((await verifyAs(app, { user_id: 'uid-b' })).status).not.toBe(429);
    });

    it('still caps one IP, so forged tokens with random phones cannot flood', async () => {
      Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 2, RATE_LIMIT_AUTH_IP_PER_15MIN: 5 });
      const app = createApp();
      const statuses = [];
      for (let i = 0; i < 6; i++) statuses.push((await verifyAs(app, { phone_number: `+91987650${String(i).padStart(4, '0')}` })).status);
      expect(statuses.slice(0, 5).every(s => s !== 429)).toBe(true);
      expect(statuses[5]).toBe(429);
    });

    it('defaults the IP ceiling to 10× the per-phone limit', () => {
      expect(loadConfig({ ...process.env, RATE_LIMIT_AUTH_PER_15MIN: undefined, RATE_LIMIT_AUTH_IP_PER_15MIN: undefined })).toMatchObject({
        RATE_LIMIT_AUTH_PER_15MIN: 30,
        RATE_LIMIT_AUTH_IP_PER_15MIN: 300,
      });
    });
  });

  it('keys per-IP limits on the client address behind one proxy hop, not the proxy (§3.2 #16)', async () => {
    Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 1 });
    const app = createApp();
    const verifyFrom = (ip: string) => request(app).post('/api/firebase-auth/verify').set('X-Forwarded-For', ip).send({});
    await verifyFrom('203.0.113.1');
    expect((await verifyFrom('203.0.113.1')).status).toBe(429);
    expect((await verifyFrom('203.0.113.2')).status).toBe(400);
  });

  it('trusts exactly one proxy hop, so a client cannot dodge a limit by spoofing X-Forwarded-For', async () => {
    Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 1 });
    const app = createApp();
    expect(app.get('trust proxy')).toBe(1);
    // Railway's edge appends the real client address; whatever the client sent before it is ignored.
    const verifyVia = (forwarded: string) => request(app).post('/api/firebase-auth/verify').set('X-Forwarded-For', forwarded).send({});
    await verifyVia('198.51.100.1, 203.0.113.9');
    expect((await verifyVia('198.51.100.2, 203.0.113.9')).status).toBe(429);
  });

  it('keeps /health out of the global limit, so probes never starve real traffic', async () => {
    Object.assign(config, { RATE_LIMIT_GLOBAL_PER_MIN: 1 });
    const app = createApp();
    for (let i = 0; i < 5; i++) expect((await request(app).get('/health')).status).toBe(200);
  });

  it('gives token refresh its own bucket (A7)', async () => {
    Object.assign(config, { RATE_LIMIT_AUTH_PER_15MIN: 1, RATE_LIMIT_REFRESH_PER_15MIN: 3 });
    const app = createApp();
    await request(app).post('/api/firebase-auth/verify').send({});
    expect((await request(app).post('/api/firebase-auth/verify').send({})).status).toBe(429);
    expect((await request(app).post('/api/firebase-auth/refresh-token').send({})).status).toBe(400);
  });

  it('limits writes per user, not per IP', async () => {
    Object.assign(config, { RATE_LIMIT_WRITE_PER_MIN: 2 });
    const app = createApp();
    const send = (userId: string) => request(app).put('/api/workers/profile').set('Authorization', `Bearer ${tokenFor(userId)}`).send({});
    await send('user-a');
    await send('user-a');
    const third = await send('user-a');
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('RATE_LIMITED');
    expect((await send('user-b')).status).not.toBe(429);
  });

  it('gives uploads their own per-user bucket of 20 per 15 minutes, not counting a voice-intro delete', async () => {
    const app = createApp();
    const upload = (userId: string) =>
      request(app).post('/api/workers/upload-document').set('Authorization', `Bearer ${tokenFor(userId)}`);
    for (let i = 0; i < 3; i++) {
      await request(app).delete('/api/workers/voice-intro').set('Authorization', `Bearer ${tokenFor('user-a')}`);
    }
    const statuses = [];
    for (let i = 0; i < UPLOADS_PER_15_MIN + 1; i++) statuses.push((await upload('user-a')).status);
    expect(statuses.slice(0, UPLOADS_PER_15_MIN).every(s => s !== 429)).toBe(true);
    const last = await upload('user-a');
    expect(statuses.at(-1)).toBe(429);
    expect(last.body.code).toBe('RATE_LIMITED');
    expect((await upload('user-b')).status).not.toBe(429);
  });

  it('puts /ready, which queries the database, behind the per-IP limit while /health stays open', async () => {
    Object.assign(config, { RATE_LIMIT_GLOBAL_PER_MIN: 2 });
    const app = createApp();
    const ready = [];
    for (let i = 0; i < 3; i++) ready.push((await request(app).get('/ready')).status);
    expect(ready[2]).toBe(429);
    for (let i = 0; i < 3; i++) expect((await request(app).get('/health')).status).toBe(200);
  });

  it('does not count reads against the write limit', async () => {
    Object.assign(config, { RATE_LIMIT_WRITE_PER_MIN: 1 });
    const app = createApp();
    for (let i = 0; i < 3; i++) expect((await request(app).get('/health')).status).toBe(200);
  });
});
