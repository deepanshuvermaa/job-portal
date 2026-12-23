/**
 * The built web app served from the API process: the old Caddyfile's rules, now in Express (site.ts).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import rateLimit from 'express-rate-limit';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { config } from '../config';
import { errorHandler, notFoundHandler } from './error-handler';
import { mountSite, SITE_CSP, siteCsp } from './site';

const SHELL = '<!doctype html><html><head><title>LocalJobs</title></head><body><div id="root"></div></body></html>';
const BIG_JS = `console.log(${JSON.stringify('x'.repeat(20_000))});`;
const VIDEO = Buffer.alloc(4096, 7);

let dir: string;
let emptyDir: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-'));
  emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-empty-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), SHELL);
  fs.writeFileSync(path.join(dir, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  fs.writeFileSync(path.join(dir, 'site.webmanifest'), '{"name":"LocalJobs"}');
  fs.writeFileSync(path.join(dir, 'bgvideo.mp4'), VIDEO);
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), BIG_JS);
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(emptyDir, { recursive: true, force: true });
});

/** The same shape as app.ts: compression, the site, a strict limiter, an API route, the JSON 404. */
function siteApp(options: { dir: string; siteHost?: string }) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(compression());
  mountSite(app, options);
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use(rateLimit({ windowMs: 60_000, limit: 1, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.get('/api/billing/status', (_req, res) => res.json({ success: true, data: { employerPays: false } }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('mountSite', () => {
  const app = () => siteApp({ dir, siteHost: 'example.com' });

  it('redirects www to the apex with 308, keeping path and query, API paths included', async () => {
    const a = app();
    const page = await request(a).get('/jobs/12?ref=wa').set('Host', 'www.example.com');
    expect(page.status).toBe(308);
    expect(page.headers.location).toBe('https://example.com/jobs/12?ref=wa');

    const api = await request(a).post('/api/auth/logout').set('Host', 'WWW.Example.com');
    expect(api.status).toBe(308);
    expect(api.headers.location).toBe('https://example.com/api/auth/logout');

    const apex = await request(a).get('/').set('Host', 'example.com');
    expect(apex.status).toBe(200);
  });

  it('serves the shell at / with the security headers, the site CSP and no-cache', async () => {
    const res = await request(app()).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toBe(SHELL);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toBe(SITE_CSP);
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['permissions-policy']).toBe('geolocation=(self), microphone=(self), camera=()');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
  });

  it('keeps the API origin out of the CSP: connect-src is same-origin', () => {
    expect(SITE_CSP).toMatch(/connect-src 'self' https:\/\/www\.google-analytics\.com/);
    expect(SITE_CSP).not.toMatch(/API_ORIGIN|undefined|\{\$/);
  });

  it('allows the Pulse tracker script and its collector', () => {
    const pulse = 'https://pulse-analytics-production-8bfd.up.railway.app';
    const directive = (name: string) => SITE_CSP.split('; ').find((part) => part.startsWith(name)) || '';
    expect(directive('script-src')).toContain(pulse);
    expect(directive('connect-src')).toContain(pulse);
  });

  it('serves deep links with the shell and no-cache', async () => {
    for (const p of ['/jobs/123', '/employer/dashboard', '/no-such-page']) {
      const res = await request(app()).get(p);
      expect(res.status, p).toBe(200);
      expect(res.text, p).toBe(SHELL);
      expect(res.headers['cache-control'], p).toBe('no-cache');
    }
  });

  it('caches existing hashed assets for a year, immutable', async () => {
    const res = await request(app()).get('/assets/index-abc123.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('answers a missing asset with an empty no-store 404, never the shell', async () => {
    for (const p of ['/assets/missing.js', '/assets/old/chunk-zzz.css', '/assets/']) {
      const res = await request(app()).get(p);
      expect(res.status, p).toBe(404);
      expect(res.headers['cache-control'], p).toBe('no-store');
      expect(res.headers['content-type'] ?? '', p).not.toMatch(/html/);
      expect(res.text ?? '', p).toBe('');
    }
  });

  it('revalidates sw.js and the manifest (no-cache)', async () => {
    for (const p of ['/sw.js', '/site.webmanifest']) {
      const res = await request(app()).get(p);
      expect(res.status, p).toBe(200);
      expect(res.headers['cache-control'], p).toBe('no-cache');
    }
  });

  it('leaves unknown /api paths to the JSON 404, without the site headers', async () => {
    const res = await request(app()).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Route not found', code: 'NOT_FOUND' });
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('never shadows /health or /ready with the shell', async () => {
    const health = await request(app()).get('/health');
    expect(health.body).toEqual({ status: 'ok' });
    const ready = await request(app()).get('/ready');
    expect(ready.status).toBe(404);
    expect(ready.body.code).toBe('NOT_FOUND');
  });

  it('does not answer a POST to a page path with the shell', async () => {
    const res = await request(app()).post('/jobs/123').send({});
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('answers HEAD on a deep link like GET, without a body', async () => {
    const res = await request(app()).head('/jobs/123');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  it('serves byte ranges (the landing video)', async () => {
    const res = await request(app()).get('/bgvideo.mp4').set('Range', 'bytes=0-99').buffer(true);
    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-99/${VIDEO.length}`);
    expect(res.headers['content-type']).toBe('video/mp4');
  });

  it('compresses text responses', async () => {
    const res = await request(app()).get('/assets/index-abc123.js').set('Accept-Encoding', 'gzip');
    expect(res.headers['content-encoding']).toBe('gzip');
  });

  it('does not spend the rate limit on site files (mounted before the limiters)', async () => {
    const a = app();
    for (let i = 0; i < 5; i++) {
      expect((await request(a).get('/jobs/1')).status).toBe(200);
      expect((await request(a).get('/assets/index-abc123.js')).status).toBe(200);
    }
    expect((await request(a).get('/api/billing/status')).status).toBe(200);
    expect((await request(a).get('/api/billing/status')).status).toBe(429);
  });

  it('puts `pages` ahead of the files and the shell, for GET and HEAD on site paths only', async () => {
    let given = '';
    const a = express();
    mountSite(a, {
      dir,
      pages: (shell) => {
        given = shell;
        return (_req, res) => {
          res.status(404).send('rendered');
        };
      },
    });
    a.use(notFoundHandler);
    a.use(errorHandler);
    // The shell is read once, at mount.
    expect(given).toBe(SHELL);
    const page = await request(a).get('/sw.js');
    expect([page.status, page.text]).toEqual([404, 'rendered']);
    expect(page.headers['content-security-policy']).toBe(SITE_CSP);
    expect((await request(a).head('/jobs-in-pune')).status).toBe(404);
    expect((await request(a).post('/jobs-in-pune')).body.code).toBe('NOT_FOUND');
    expect((await request(a).get('/api/nope')).body).toEqual({ success: false, error: 'Route not found', code: 'NOT_FOUND' });
  });

  it('serves only the www redirect when there is no built site', async () => {
    const a = siteApp({ dir: emptyDir, siteHost: 'example.com' });
    expect((await request(a).get('/').set('Host', 'www.example.com')).status).toBe(308);
    const res = await request(a).get('/jobs/1');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('has no www redirect without a site host (local runs)', async () => {
    const res = await request(siteApp({ dir })).get('/').set('Host', 'www.example.com');
    expect(res.status).toBe(200);
  });
});

describe('the Firebase Auth emulator in the CSP (development only)', () => {
  const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

  it('allows the emulator host for connect-src and frame-src in development', () => {
    const csp = siteCsp({ production: false, authEmulatorHost: '127.0.0.1:9099' });
    expect(directive(csp, 'connect-src')).toContain(' http://127.0.0.1:9099');
    expect(directive(csp, 'frame-src')).toContain(' http://127.0.0.1:9099');
    expect(directive(csp, 'script-src')).not.toContain('9099');
  });

  it('keeps the exact production policy in production, even if the variable were set', () => {
    expect(siteCsp({ production: true, authEmulatorHost: '127.0.0.1:9099' })).toBe(SITE_CSP);
    expect(siteCsp({ production: true })).toBe(SITE_CSP);
  });

  it('is the production policy in development without an emulator', () => {
    expect(siteCsp({ production: false })).toBe(SITE_CSP);
  });

  it.each(['127.0.0.1:9099; script-src *', 'http://127.0.0.1:9099', 'host 9099', ''])('ignores a malformed emulator host %j', (host) => {
    expect(siteCsp({ production: false, authEmulatorHost: host })).toBe(SITE_CSP);
  });

  it('sends the emulator CSP from mountSite in development', async () => {
    const app = express();
    mountSite(app, { dir, production: false, authEmulatorHost: 'localhost:9099' });
    const res = await request(app).get('/auth/phone');
    expect(directive(res.headers['content-security-policy'], 'connect-src')).toContain(' http://localhost:9099');
  });

  it('createApp in production sends the exact production CSP', async () => {
    const original = { ...config };
    try {
      Object.assign(config, { SITE_DIR: dir, NODE_ENV: 'production', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' });
      expect((await request(createApp()).get('/')).headers['content-security-policy']).toBe(SITE_CSP);
      Object.assign(config, { NODE_ENV: 'development' });
      expect((await request(createApp()).get('/')).headers['content-security-policy']).toContain('connect-src \'self\' http://127.0.0.1:9099');
    } finally {
      // Spelled out: a key absent from the original config would survive Object.assign.
      Object.assign(config, original, { FIREBASE_AUTH_EMULATOR_HOST: original.FIREBASE_AUTH_EMULATOR_HOST });
    }
  });
});

describe('createApp serves the site from config.SITE_DIR', () => {
  const original = { ...config };
  afterEach(() => {
    Object.assign(config, original);
  });

  it('serves the shell, the assets and the JSON 404 from one app', async () => {
    Object.assign(config, { SITE_DIR: dir, SITE_HOST: 'example.com' });
    const app = createApp();
    const shell = await request(app).get('/jobs/123');
    expect(shell.status).toBe(200);
    expect(shell.text).toBe(SHELL);
    expect(shell.headers['content-security-policy']).toBe(SITE_CSP);
    expect((await request(app).get('/assets/index-abc123.js')).headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect((await request(app).get('/assets/missing.js')).status).toBe(404);
    expect((await request(app).get('/api/nope')).body.code).toBe('NOT_FOUND');
    expect((await request(app).get('/').set('Host', 'www.example.com')).status).toBe(308);
  });
});
