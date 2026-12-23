import type { Language } from '../../types';
import { getAuthStrings, type AuthErrorKey } from './strings';

/**
 * Maps Firebase auth error codes and backend error `code` values to a fixed set of
 * user-facing messages. Raw error text is never shown to users.
 */

export const FIREBASE_ERROR_MAP: Record<string, AuthErrorKey> = {
  'auth/invalid-phone-number': 'invalidPhone',
  'auth/missing-phone-number': 'invalidPhone',
  'auth/invalid-verification-code': 'wrongCode',
  'auth/missing-verification-code': 'wrongCode',
  'auth/code-expired': 'codeExpired',
  'auth/session-expired': 'codeExpired',
  'auth/invalid-verification-id': 'codeExpired',
  'auth/missing-verification-id': 'codeExpired',
  'auth/too-many-requests': 'tooMany',
  'auth/quota-exceeded': 'tooMany',
  'auth/network-request-failed': 'offline',
  'auth/user-disabled': 'suspended',
  // reCAPTCHA / app verification failures fall back to the generic message on purpose.
  'auth/captcha-check-failed': 'generic',
  'auth/invalid-app-credential': 'generic',
  'auth/missing-app-credential': 'generic',
  'auth/internal-error': 'generic',
};

export const BACKEND_ERROR_MAP: Record<string, AuthErrorKey> = {
  ACCOUNT_SUSPENDED: 'suspended',
  ACCOUNT_DELETED: 'removed',
  RATE_LIMITED: 'tooMany',
  VALIDATION_ERROR: 'validation',
  // #18: the server accepts only +91 mobiles, whatever Firebase verified.
  PHONE_NOT_SUPPORTED: 'phoneNotSupported',
  WRONG_PASSWORD: 'wrongPassword',
  PASSWORD_LOCKED: 'passwordLocked',
  PASSWORD_EXPIRED: 'passwordExpired',
};

/** An error raised by the auth flow itself, already mapped to a message key. */
export class AuthFlowError extends Error {
  readonly key: AuthErrorKey;
  constructor(key: AuthErrorKey) {
    super(key);
    this.name = 'AuthFlowError';
    this.key = key;
  }
}

interface ErrorLike {
  code?: unknown;
  key?: unknown;
  response?: { status?: number; data?: { code?: unknown } };
  request?: unknown;
  isAxiosError?: boolean;
}

/** A short, non-sensitive identifier for analytics (`otp_send_failed{code}`). */
export function authErrorCode(err: unknown): string {
  if (err instanceof AuthFlowError) return err.key;
  const e = (err ?? {}) as ErrorLike;
  const backendCode = e.response?.data?.code;
  if (typeof backendCode === 'string') return backendCode;
  if (typeof e.response?.status === 'number') return `http_${e.response.status}`;
  if (typeof e.code === 'string') return e.code;
  return 'unknown';
}

export function mapAuthError(err: unknown): AuthErrorKey {
  if (err instanceof AuthFlowError) return err.key;
  const e = (err ?? {}) as ErrorLike;

  // Backend (axios) errors
  if (e.response) {
    const code = e.response.data?.code;
    if (typeof code === 'string' && BACKEND_ERROR_MAP[code]) return BACKEND_ERROR_MAP[code];
    if (e.response.status === 429) return 'tooMany';
    return 'generic';
  }

  // Firebase errors carry `code: 'auth/...'`
  if (typeof e.code === 'string') {
    if (FIREBASE_ERROR_MAP[e.code]) return FIREBASE_ERROR_MAP[e.code];
    // axios network failure: request sent, no response
    if (e.code === 'ERR_NETWORK' || e.code === 'ECONNABORTED') return 'offline';
  }

  if (e.isAxiosError && e.request && !e.response) return 'offline';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';

  return 'generic';
}

export function authErrorMessage(key: AuthErrorKey, lang: Language): string {
  return getAuthStrings(lang).errors[key];
}
