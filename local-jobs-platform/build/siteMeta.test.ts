import { describe, expect, it } from 'vitest';
import { siteOrigin, siteRoot } from './siteMeta';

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
