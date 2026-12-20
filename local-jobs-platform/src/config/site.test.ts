import { describe, expect, it } from 'vitest';
import { resolveSiteOrigin, siteUrl } from './site';

describe('site address', () => {
  it('uses the configured origin and drops any path or slash', () => {
    expect(resolveSiteOrigin('https://example.com/x/', 'http://fallback.test')).toBe('https://example.com');
  });

  it('follows the page address when nothing is configured or the value is broken', () => {
    expect(resolveSiteOrigin(undefined, 'http://fallback.test')).toBe('http://fallback.test');
    expect(resolveSiteOrigin('not a url', 'http://fallback.test')).toBe('http://fallback.test');
  });

  it('builds absolute URLs under the base path with no domain baked in', () => {
    expect(siteUrl()).toMatch(/^https?:\/\/[^/]+\/$/);
    expect(siteUrl('/jobs')).toMatch(/^https?:\/\/[^/]+\/jobs$/);
    expect(siteUrl()).not.toMatch(/deepanshuverma/);
  });
});
