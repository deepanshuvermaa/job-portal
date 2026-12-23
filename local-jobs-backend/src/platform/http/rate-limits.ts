import type { Request, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { bearerToken, verifyAccessToken, verifyRefreshToken } from '../auth/tokens';
import { AppError } from './app-error';

const MINUTE = 60_000;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Uploads cost far more than other writes (5 MB in memory, a Cloudinary upload, OCR for an ID), so they get a
 * bucket of their own. Onboarding needs about six files; this leaves room for retries on a poor network.
 */
export const UPLOADS_PER_15_MIN = 20;

/** Every route that takes a file. A new upload route must be added here. */
export const UPLOAD_PATHS = ['/api/workers/upload-document', '/api/employers/upload-document', '/api/workers/voice-intro'];

/** The sign-in routes. Their limits run after the JSON parser, because the key comes from the body. */
export const AUTH_PATHS = ['/api/firebase-auth/verify', '/api/firebase-auth/register', '/api/auth/password/login'];

/**
 * The person a sign-in is for: the phone typed for a password sign-in, else the phone in the Firebase ID token,
 * else its uid, else the IP. Both ways in for one number share a bucket. The token is only decoded here, not
 * verified: a forged token buys a fresh bucket but still fails verification in the route, and the per-IP ceiling
 * bounds how many buckets one address can open.
 */
export function signInKey(req: Request): string {
  const body = req.body as { firebaseToken?: unknown; phone?: unknown } | undefined;
  if (typeof body?.phone === 'string' && /^\d{10}$/.test(body.phone.trim())) return `phone:${body.phone.trim()}`;
  const token: unknown = body?.firebaseToken;
  if (typeof token === 'string') {
    const claims = jwt.decode(token);
    if (claims && typeof claims === 'object') {
      const phone = typeof claims.phone_number === 'string' ? claims.phone_number.replace(/\D/g, '').slice(-10) : '';
      if (phone.length === 10) return `phone:${phone}`;
      const uid = claims.user_id ?? claims.sub;
      if (typeof uid === 'string' && uid) return `uid:${uid}`;
    }
  }
  return `ip:${req.ip}`;
}

const limited: RequestHandler = (_req, _res, next) => {
  next(new AppError('RATE_LIMITED', 429, 'Too many requests. Please wait a moment and try again.'));
};

/** Writes are limited per user when a valid token is present (CGNAT makes IP buckets unfair). */
function writerKey(req: Request): string {
  const token = bearerToken(req);
  if (token) {
    try {
      return `user:${verifyAccessToken(token).userId}`;
    } catch {
      // An invalid token is limited by IP like an anonymous caller; authenticate() rejects it later.
    }
  }
  return `ip:${req.ip}`;
}

/** The token refresh route. Its per-person limit runs after the JSON parser, because the key comes from the body. */
export const REFRESH_PATH = '/api/firebase-auth/refresh-token';

/**
 * Refreshes are limited per person (#17), like writes: one carrier IP carries thousands of phones, and every one
 * of them refreshes on app open. The token is verified (one HMAC), so a forged one counts against its IP.
 */
export function refreshKey(req: Request): string {
  const token: unknown = (req.body as { refreshToken?: unknown } | undefined)?.refreshToken;
  if (typeof token === 'string') {
    try {
      return `user:${verifyRefreshToken(token).userId}`;
    } catch {
      // Falls through to the IP; the route answers 401.
    }
  }
  return `ip:${req.ip}`;
}

/** A per-IP ceiling in front of a per-person limit, wide enough for a carrier NAT: 10 people's worth. */
const IP_CEILING_FACTOR = 10;

const limiter = (windowMs: number, limit: number, extra: Partial<Parameters<typeof rateLimit>[0]> = {}) =>
  rateLimit({ windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, handler: limited, ...extra });

/** Built per app instance so each instance has its own in-memory counters. */
export function createRateLimiters() {
  return {
    global: limiter(MINUTE, config.RATE_LIMIT_GLOBAL_PER_MIN),
    auth: limiter(15 * MINUTE, config.RATE_LIMIT_AUTH_PER_15MIN, { keyGenerator: signInKey }),
    authIp: limiter(15 * MINUTE, config.RATE_LIMIT_AUTH_IP_PER_15MIN),
    refresh: limiter(15 * MINUTE, config.RATE_LIMIT_REFRESH_PER_15MIN, { keyGenerator: refreshKey }),
    refreshIp: limiter(15 * MINUTE, config.RATE_LIMIT_REFRESH_PER_15MIN * IP_CEILING_FACTOR),
    writes: limiter(MINUTE, config.RATE_LIMIT_WRITE_PER_MIN, {
      skip: req => SAFE_METHODS.has(req.method),
      keyGenerator: writerKey,
    }),
    uploads: limiter(15 * MINUTE, UPLOADS_PER_15_MIN, {
      skip: req => req.method !== 'POST',
      keyGenerator: writerKey,
    }),
  };
}
