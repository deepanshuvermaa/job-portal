/**
 * The public address of the app, from VITE_SITE_URL (set per deployment, see docs/runbooks/DEPLOY.md).
 * With no value it follows the address the page was opened on, so nothing here names a real domain.
 */
export function resolveSiteOrigin(raw: string | undefined, fallback: string): string {
  try {
    return new URL(raw?.trim() || fallback).origin;
  } catch {
    return fallback;
  }
}

const runtimeOrigin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;

/** `https://example.com`, with no trailing slash. */
export const SITE_ORIGIN = resolveSiteOrigin(import.meta.env.VITE_SITE_URL as string | undefined, runtimeOrigin);

/** Absolute URL of a path inside the app, honouring the base path (`/` on Railway). BASE_URL ends in a slash. */
export function siteUrl(path = ''): string {
  return `${SITE_ORIGIN}${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
}
