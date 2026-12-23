import { describe, expect, it, vi } from 'vitest';
import { resolveSiteOrigin } from './site';

describe('site address', () => {
  it('uses the configured origin and drops any path or slash', () => {
    expect(resolveSiteOrigin('https://example.com/x/', 'http://fallback.test')).toBe('https://example.com');
  });

  it('follows the page address when nothing is configured or the value is broken', () => {
    expect(resolveSiteOrigin(undefined, 'http://fallback.test')).toBe('http://fallback.test');
    expect(resolveSiteOrigin('not a url', 'http://fallback.test')).toBe('http://fallback.test');
  });

  it('builds absolute URLs under the base path with no domain baked in', async () => {
    // A developer's .env may set the real address; the point here is that the source code does not.
    vi.stubEnv('VITE_SITE_URL', '');
    vi.resetModules();
    const { siteUrl: fresh } = await import('./site');
    expect(fresh()).toMatch(/^https?:\/\/[^/]+\/$/);
    expect(fresh('/jobs')).toMatch(/^https?:\/\/[^/]+\/jobs$/);
    expect(fresh()).not.toMatch(/deepanshuverma/);
    vi.unstubAllEnvs();
  });
});
