import type { UserRole } from '../../types';
import { roleHome } from '../../shared/lib/routes';

export type Intent = 'worker' | 'employer';

const PROBE_ORIGIN = 'https://localjobs.invalid';

/**
 * Accepts only same-origin, app-relative paths ("/worker/jobs/12?tab=a").
 * Rejects absolute URLs, protocol-relative ("//evil.com"), backslash tricks ("/\evil.com"),
 * control characters, and auth pages (to avoid redirect loops). Returns null when rejected.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//')) return null;
  if (value.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;

  const path = url.pathname;
  if (path === '/auth' || path.startsWith('/auth/') || path.startsWith('/admin/login')) return null;
  if (path.endsWith('/signup')) return null;

  return `${path}${url.search}${url.hash}`;
}

/**
 * Reads the post-login destination from the query string. `next` wins over the legacy
 * `redirect` alias (the old landing page linked with `?redirect=`, and those links are still shared); both are validated.
 */
export function nextFromSearch(params: URLSearchParams): string | null {
  const next = params.get('next');
  if (next !== null) return safeNext(next);
  return safeNext(params.get('redirect'));
}

export function parseIntent(raw: string | null | undefined): Intent | null {
  return raw === 'worker' || raw === 'employer' ? raw : null;
}

/** The role's home (one map, in shared/lib/routes); a missing or unknown role must sign in first. */
export function dashboardFor(role: UserRole | string | undefined): string {
  return role === 'worker' || role === 'employer' || role === 'admin' ? roleHome(role) : '/auth/phone';
}

/** Where to go after a successful login or signup. */
export function postAuthPath(role: UserRole | string | undefined, next: string | null | undefined): string {
  return safeNext(next) ?? dashboardFor(role);
}

/** `/auth/phone` with `next` preserved, for bouncing back to the start of the flow. */
export function phonePath(next?: string | null): string {
  const safe = safeNext(next);
  return safe ? `/auth/phone?next=${encodeURIComponent(safe)}` : '/auth/phone';
}

/**
 * The side a deep link belongs to: someone sent to `/worker/...` (say, from Apply on a job) wants work,
 * and `/employer/...` wants staff. A new user with such a link skips the "what are you looking for" step.
 */
export function intentFromNext(next: string | null | undefined): Intent | null {
  const safe = safeNext(next);
  if (!safe) return null;
  if (/^\/worker(\/|$|\?)/.test(safe)) return 'worker';
  if (/^\/employer(\/|$|\?)/.test(safe)) return 'employer';
  return null;
}

export function signupPathFor(intent: Intent): string {
  return intent === 'employer' ? '/employer/signup' : '/worker/signup';
}
