import type { Plugin } from 'vite';

/**
 * Everything that needs the public address of the site is derived here, at build time, from
 * VITE_SITE_URL, so the domain lives in one Railway variable and nowhere in the repository.
 */

const DEV_SITE = 'http://localhost:5173';

/** The public routes worth indexing. Signed-in screens stay out (and are disallowed in robots.txt). */
export const SITEMAP_ROUTES: ReadonlyArray<{ path: string; changefreq: string; priority: string }> = [
  { path: '', changefreq: 'daily', priority: '1.0' },
  { path: 'jobs', changefreq: 'hourly', priority: '0.9' },
  { path: 'worker/signup', changefreq: 'weekly', priority: '0.9' },
  { path: 'employer/signup', changefreq: 'weekly', priority: '0.9' },
  { path: 'auth/phone', changefreq: 'weekly', priority: '0.7' },
  { path: 'terms', changefreq: 'monthly', priority: '0.4' },
  { path: 'privacy', changefreq: 'monthly', priority: '0.4' },
  { path: 'refund-policy', changefreq: 'monthly', priority: '0.4' },
  { path: 'grievance', changefreq: 'monthly', priority: '0.4' },
];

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

export function sitemapXml(root: string, lastmod: string): string {
  const urls = SITEMAP_ROUTES.map(
    ({ path, changefreq, priority }) =>
      `  <url>\n    <loc>${root}${path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** robots.txt must hold an absolute sitemap URL, so its template carries a placeholder. */
export function robotsTxt(template: string, root: string): string {
  return template.replaceAll('%VITE_SITE_URL%', root);
}

export function siteMeta(options: { siteUrl: string | undefined; base: string; production: boolean; robotsTemplate: string }): Plugin {
  const origin = siteOrigin(options.siteUrl, options.production);
  const root = siteRoot(origin, options.base);
  return {
    name: 'site-meta',
    // Runs before Vite's own %ENV% substitution, so the value is normalised rather than pasted raw.
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%VITE_SITE_URL%', root) },
    generateBundle() {
      const lastmod = new Date().toISOString().slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(root, lastmod) });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(options.robotsTemplate, root) });
    },
  };
}
