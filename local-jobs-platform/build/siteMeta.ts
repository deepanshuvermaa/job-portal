import type { Plugin } from 'vite';

/**
 * Everything that needs the public address of the site is derived here, at build time, from
 * VITE_SITE_URL, so the domain lives in one Railway variable and nowhere in the repository.
 * robots.txt and the sitemaps are not built here: the API serves them from the live jobs (modules/seo).
 */

const DEV_SITE = 'http://localhost:5173';

/** `https://example.com`, with no path and no trailing slash. A pasted sub-path or slash is tolerated. */
export function siteOrigin(raw: string | undefined, requireIt: boolean): string {
  const value = raw?.trim();
  if (!value) {
    if (requireIt) throw new Error('VITE_SITE_URL must be set for production builds (for example https://example.com).');
    return DEV_SITE;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`VITE_SITE_URL is not a valid URL: "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('VITE_SITE_URL must start with https://');
  return url.origin;
}

/** The address of the app's root: origin plus the base path, always ending in a slash. */
export function siteRoot(origin: string, base: string): string {
  const path = `/${base.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
  return `${origin}${path}`;
}

export function siteMeta(options: { siteUrl: string | undefined; base: string; production: boolean }): Plugin {
  const origin = siteOrigin(options.siteUrl, options.production);
  const root = siteRoot(origin, options.base);
  return {
    name: 'site-meta',
    // Runs before Vite's own %ENV% substitution, so the value is normalised rather than pasted raw.
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%VITE_SITE_URL%', root) },
  };
}
