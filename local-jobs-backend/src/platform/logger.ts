/**
 * The single logger. Every request gets an id (from a well-formed `x-request-id` header
 * or a new UUID) that is echoed back in the response. Secrets and phone numbers are redacted.
 */
import { randomUUID } from 'crypto';
import path from 'path';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { config } from './config';

const SENSITIVE_KEYS = [
  'authorization',
  'cookie',
  'phone',
  'contact_phone',
  'phone_number',
  'token',
  'firebaseToken',
  'accessToken',
  'refreshToken',
  'password',
  'aadhaar_number',
  'private_key',
];

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map(key => `*.${key}`),
  ...SENSITIVE_KEYS.map(key => `*.*.${key}`),
];

// Key redaction cannot see a number inside a string, such as a provider or database error message.
const AADHAAR_LIKE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g;
const PHONE_LIKE = /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{9}(?!\d)/g;

/** Masks Indian mobile numbers and 12-digit (Aadhaar-shaped) numbers in free text. */
export const maskPii = (text: string): string => text.replace(AADHAAR_LIKE, '[number]').replace(PHONE_LIKE, '[phone]');

/** pg error fields that quote row values, e.g. `Key (phone)=(…)` or `Failing row contains (…)`. */
const ROW_ECHO_FIELDS = ['detail', 'where', 'hint', 'internalQuery', 'parameters', 'query'];

/** The standard error serializer, minus the fields that quote data and with numbers masked in the text. */
export function serializeError(err: Error): Record<string, unknown> {
  const out: Record<string, unknown> = { ...pino.stdSerializers.err(err) };
  for (const field of ROW_ECHO_FIELDS) delete out[field];
  for (const field of ['message', 'stack'] as const) {
    if (typeof out[field] === 'string') out[field] = maskPii(out[field] as string);
  }
  return out;
}

/** `worker` when the process was started from worker.ts/worker.js, else `api`, so the two can be told apart in log search. */
export function serviceFor(entrypoint: string | undefined): 'api' | 'worker' {
  return entrypoint && path.basename(entrypoint).replace(/\.[cm]?[jt]s$/, '') === 'worker' ? 'worker' : 'api';
}

export const logger = pino({
  level: config.LOG_LEVEL,
  base: { service: serviceFor(process.argv[1]) },
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  serializers: { err: serializeError },
});

const REQUEST_ID_FORMAT = /^[A-Za-z0-9._-]{8,64}$/;

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && REQUEST_ID_FORMAT.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  serializers: {
    err: serializeError,
    // Query strings are dropped: they can carry search terms and other user input.
    req: req => ({ id: req.id, method: req.method, path: String(req.url ?? '').split('?')[0] }),
    res: res => ({ statusCode: res.statusCode }),
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
});
