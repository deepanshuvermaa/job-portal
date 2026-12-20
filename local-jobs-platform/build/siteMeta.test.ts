import { describe, expect, it } from 'vitest';
import { robotsTxt, SITEMAP_ROUTES, siteOrigin, siteRoot, sitemapXml } from './siteMeta';

describe('siteOrigin', () => {
  it('reduces whatever was pasted to a bare origin', () => {
    expect(siteOrigin('https://example.com/', true)).toBe('https://example.com');
    expect(siteOrigin(' https://example.com/local-job-portal/ ', true)).toBe('https://example.com');
  });

  it('is required for a production build, with no baked-in fallback', () => {
    expect(() => siteOrigin(undefined, true)).toThrow('VITE_SITE_URL');
    expect(() => siteOrigin('', true)).toThrow('VITE_SITE_URL');
  });

  it('falls back to localhost outside production', () => {
    expect(siteOrigin(undefined, false)).toBe('http://localhost:5173');
  });

  it('rejects a value that is not a web address', () => {
    expect(() => siteOrigin('example.com', true)).toThrow('not a valid URL');
    expect(() => siteOrigin('ftp://example.com', true)).toThrow('https');
  });
});

describe('siteRoot', () => {
  it.each([
    ['/', 'https://example.com/'],
    ['', 'https://example.com/'],
    ['/app/', 'https://example.com/app/'],
    ['app', 'https://example.com/app/'],
  ])('joins the base path %j', (base, expected) => {
    expect(siteRoot('https://example.com', base)).toBe(expected);
  });
});

describe('sitemap and robots', () => {
  const root = 'https://example.com/';

  it('lists absolute URLs on the configured site only', () => {
    const xml = sitemapXml(root, '2026-12-20');
    const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toHaveLength(SITEMAP_ROUTES.length);
    expect(locs[0]).toBe('https://example.com/');
    expect(locs.every((loc) => loc.startsWith(root))).toBe(true);
    expect(xml).not.toMatch(/deepanshuverma|local-job-portal/);
  });

  it('points robots.txt at the sitemap on the configured site', () => {
    const out = robotsTxt('User-agent: *\nSitemap: %VITE_SITE_URL%sitemap.xml\n', root);
    expect(out).toContain('Sitemap: https://example.com/sitemap.xml');
    expect(out).not.toContain('%VITE_SITE_URL%');
  });
});
