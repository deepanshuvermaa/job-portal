/**
 * Serves the built PWA from the same process and origin as the API (one Railway service). These are the rules the
 * old Caddyfile applied, ported one for one:
 * - www.<SITE_HOST> answers 308 to https://<SITE_HOST> with the same path and query, for every path;
 * - site responses carry the security headers and the site CSP (connect-src 'self' now covers the API);
 * - /assets/* that exist are immutable for a year; /assets/* that are missing are a plain 404 with no-store, never
 *   the shell, so a chunk from an older deploy fails cleanly and the app reloads onto the new build;
 * - every other file (index.html, sw.js, the manifest, icons) and every deep link revalidate: no-cache;
 * - GET/HEAD on any other non-API path gets index.html (the app renders its own 404);
 * - ahead of the files, `pages` answers the paths the server renders itself (robots.txt, sitemaps, SEO pages);
 * - /api/*, /health and /ready are never touched here, so an unknown /api path stays a JSON 404.
 * Range requests (bgvideo.mp4) come from express.static; compression is the app's.
 * Mounted before every rate limiter: loading the site never spends a visitor's API allowance.
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type RequestHandler } from 'express';
import { logger } from '../logger';

/** The old Caddyfile's CSP, minus {$API_ORIGIN}: the API is same-origin now, so 'self' covers it. */
export const SITE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://www.google.com https://www.gstatic.com https://apis.google.com https://checkout.razorpay.com https://pulse-analytics-production-8bfd.up.railway.app blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https: blob:",
  "media-src 'self' blob: https://d8j0ntlcm91z4.cloudfront.net https://res.cloudinary.com",
  "connect-src 'self' https://www.google-analytics.com https://*.googleapis.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://www.google.com https://www.gstatic.com https://firebaseinstallations.googleapis.com https://content-firebaseappcheck.googleapis.com https://api.razorpay.com https://lumberjack.razorpay.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io https://pulse-analytics-production-8bfd.up.railway.app",
  "frame-src 'self' https://www.google.com https://recaptcha.google.com https://www.recaptcha.net https://*.firebaseapp.com https://api.razorpay.com https://checkout.razorpay.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const SITE_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), microphone=(self), camera=()',
  // Firebase sign-in and Razorpay checkout open popups that must be able to report back.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Content-Security-Policy': SITE_CSP,
};

/** host:port as FIREBASE_AUTH_EMULATOR_HOST gives it (127.0.0.1:9099, localhost:9099, [::1]:9099): nothing that could end a directive. */
const EMULATOR_HOST = /^[A-Za-z0-9.-]+:\d{1,5}$|^\[[0-9A-Fa-f:]+\]:\d{1,5}$/;

/**
 * The CSP for one deployment. Production is always exactly SITE_CSP. In development, with the Firebase Auth emulator
 * configured, the browser also talks to the emulator over plain http (identitytoolkit and securetoken calls, and its
 * sign-in handler page), so that one origin is added to connect-src and frame-src.
 */
export function siteCsp({ production, authEmulatorHost }: { production: boolean; authEmulatorHost?: string }): string {
  if (production || !authEmulatorHost || !EMULATOR_HOST.test(authEmulatorHost)) return SITE_CSP;
  const emulator = `http://${authEmulatorHost}`;
  return SITE_CSP.split('; ')
    .map((directive) => (/^(connect|frame)-src /.test(directive) ? directive.replace(/^(\S+) 'self'/, `$1 'self' ${emulator}`) : directive))
    .join('; ');
}

/** Paths the API owns. The site never serves, caches or falls back on them. */
const API_PREFIXES = ['/api', '/health', '/ready'];
export const isApiPath = (pathname: string) => API_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

const isRead = (req: Request) => req.method === 'GET' || req.method === 'HEAD';

export interface SiteOptions {
  /** The built frontend (Vite `dist`): index.html, sw.js, assets/, icons. */
  dir: string;
  /** The bare apex domain, e.g. "localjobs.in". Without it there is no www redirect (local runs). */
  siteHost?: string;
  /** Anything but an explicit false gets the production CSP. */
  production?: boolean;
  /** FIREBASE_AUTH_EMULATOR_HOST: allowed in the CSP outside production only. */
  authEmulatorHost?: string;
  /**
   * Pages filled in on the server (modules/seo). Given the shell's text, read once at mount; it answers GET/HEAD on its
   * own paths and passes every other request on, so those keep today's behaviour.
   */
  pages?: (shell: string) => RequestHandler;
}

export function mountSite(app: Express, { dir, siteHost, production = true, authEmulatorHost, pages }: SiteOptions): void {
  // The canonical host: one address for cookies, storage, the service worker's scope and search ranking.
  if (siteHost) {
    const www = `www.${siteHost}`;
    app.use((req, res, next) => {
      if (req.hostname?.toLowerCase() !== www) return next();
      res.redirect(308, `https://${siteHost}${req.originalUrl}`);
    });
  }

  const root = path.resolve(dir);
  const shell = path.join(root, 'index.html');
  if (!fs.existsSync(shell)) {
    logger.warn({ dir: root }, 'no built site (index.html missing): serving the API only');
    return;
  }

  const siteHeaders = { ...SITE_HEADERS, 'Content-Security-Policy': siteCsp({ production, authEmulatorHost }) };
  const headers: RequestHandler = (req, res, next) => {
    if (isApiPath(req.path)) return next();
    for (const [name, value] of Object.entries(siteHeaders)) res.setHeader(name, value);
    next();
  };

  const revalidate = (res: express.Response) => res.setHeader('Cache-Control', 'no-cache');

  app.use(headers);
  if (pages) {
    const render = pages(fs.readFileSync(shell, 'utf8'));
    app.use((req, res, next) => (isRead(req) && !isApiPath(req.path) ? render(req, res, next) : next()));
  }
  app.use(
    '/assets',
    express.static(path.join(root, 'assets'), { index: false, redirect: false, immutable: true, maxAge: '365d' }),
    (req, res, next) => {
      if (!isRead(req)) return next();
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).end();
    },
  );
  const files = express.static(root, { index: false, redirect: false, cacheControl: false, setHeaders: revalidate });
  app.use((req, res, next) => (isApiPath(req.path) ? next() : files(req, res, next)));
  app.use((req, res, next) => {
    if (!isRead(req) || isApiPath(req.path)) return next();
    revalidate(res);
    res.sendFile(shell, { cacheControl: false });
  });
}
