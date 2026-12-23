import { isAxiosError } from 'axios';

/** Error codes from CONTRACTS §4, plus NETWORK (no response) and OFFLINE (the phone said it has no connection, so nothing was sent). */
export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_DELETED',
  'INSUFFICIENT_CREDITS',
  'ALREADY_APPLIED',
  'DAILY_LIMIT_REACHED',
  'JOB_NOT_OPEN',
  'EMPLOYER_NOT_IN_GOOD_STANDING',
  'JOB_FILLED',
  'WORKER_EXCLUDED',
  'OFFER_LAPSED',
  'ALREADY_HIRED',
  'APPLICATION_WITHDRAWN',
  'TRY_AGAIN',
  'PAYMENT_INVALID',
  'PLAN_LIMIT',
  'PAYMENTS_DISABLED',
  'PAYMENTS_NOT_CONFIGURED',
  'NOT_HIREABLE',
  'INTERVIEW_CLOSED',
  'NO_SHOW_WINDOW',
  'VERIFICATION_REQUIRED',
  'CHECKOUT_IN_PROGRESS',
  'INTERVIEW_ALREADY_SCHEDULED',
  'POSTING_SUSPENDED',
  'CONTACT_REVOKED',
  'WRONG_PASSWORD',
  'PASSWORD_LOCKED',
  'PASSWORD_EXPIRED',
  'INTERNAL',
  'NETWORK',
  'OFFLINE',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

const isKnownCode = (value: unknown): value is ApiErrorCode =>
  typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value);

/** Used while the backend still answers without `code` (pre-S1 responses). */
const STATUS_FALLBACK: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  402: 'INSUFFICIENT_CREDITS',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
  429: 'RATE_LIMITED',
};

/**
 * Thrown by the api client instead of sending a request while the device is offline, so a screen fails at
 * once with a clear message rather than waiting on a request that cannot finish (E-13).
 */
export class OfflineError extends Error {
  constructor() {
    super('The device is offline');
    this.name = 'OfflineError';
  }
}

/** Errors the user was already told about. The shared mutation handler skips them, so nobody sees two toasts. */
const told = new WeakSet<object>();

/** Call when a handler shows its own message for `error`. `apiErrorMessage` and `getApiErrorCode` do it for you. */
export function markErrorTold(error: unknown): void {
  if (typeof error === 'object' && error !== null) told.add(error);
}

export const wasErrorTold = (error: unknown): boolean => typeof error === 'object' && error !== null && told.has(error);

/** True for a failure that is about the connection, not about the request: offline, or no response at all. */
export function isConnectionError(error: unknown): boolean {
  return error instanceof OfflineError || (isAxiosError(error) && !error.response);
}

export function getApiErrorCode(error: unknown): ApiErrorCode {
  markErrorTold(error);
  if (error instanceof OfflineError) return 'OFFLINE';
  if (!isAxiosError(error)) return 'INTERNAL';
  if (!error.response) return 'NETWORK';
  const body = error.response.data as { code?: unknown } | undefined;
  if (isKnownCode(body?.code)) return body.code;
  return STATUS_FALLBACK[error.response.status] ?? 'INTERNAL';
}

/**
 * A translated, user-safe message for any API failure. Raw server text is never shown,
 * because it is English-only and may leak internals.
 */
export function apiErrorMessage(error: unknown, t: (key: string) => string): string {
  return t(`apiErrors.${getApiErrorCode(error)}`);
}

export interface ApiFieldError {
  path: string;
  message: string;
}

/**
 * The per-field problems of a VALIDATION_ERROR (`errors: [{ path, message }]`), so a form can mark the
 * field instead of showing one generic box. The server text is English: show your own message for the
 * field, never `message`.
 */
/** Values the server sent to word a specific error (`details`), such as `{ limit: 3 }` for PLAN_LIMIT. */
export function apiErrorDetails(error: unknown): Record<string, unknown> {
  if (!isAxiosError(error)) return {};
  const details = (error.response?.data as { details?: unknown } | undefined)?.details;
  return typeof details === 'object' && details !== null ? (details as Record<string, unknown>) : {};
}

export function apiFieldErrors(error: unknown): ApiFieldError[] {
  if (!isAxiosError(error)) return [];
  const body = error.response?.data as { errors?: unknown } | undefined;
  if (!Array.isArray(body?.errors)) return [];
  return body.errors.filter(
    (e): e is ApiFieldError => typeof e?.path === 'string' && typeof e?.message === 'string',
  );
}
