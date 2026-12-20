import { describe, expect, it } from 'vitest';
import { intentFromNext, nextFromSearch, parseIntent, postAuthPath, safeNext } from '../redirect';

describe('safeNext (open-redirect protection)', () => {
  it.each([
    '/worker/jobs/42',
    '/employer/browse-workers',
    '/worker/jobs?city=Indore&q=driver',
    '/notifications#latest',
  ])('accepts same-origin app path %s', (path) => {
    expect(safeNext(path)).toBe(path);
  });

  it.each([
    'https://evil.example/phish',
    '//evil.example/phish',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    'worker/jobs',
    '/\t/evil.example',
    '/\n/evil.example',
    '',
    '   ',
  ])('rejects %j', (value) => {
    expect(safeNext(value)).toBeNull();
  });

  it('keeps percent-encoded text as a same-origin path (never decoded into a host)', () => {
    expect(safeNext('/%2F%2Fevil.example')).toBe('/%2F%2Fevil.example');
  });

  it('rejects auth and signup pages to avoid loops', () => {
    expect(safeNext('/auth/phone')).toBeNull();
    expect(safeNext('/auth/role-select')).toBeNull();
    expect(safeNext('/admin/login')).toBeNull();
    expect(safeNext('/worker/signup')).toBeNull();
  });

  it('rejects non-strings', () => {
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});

describe('nextFromSearch (?next and the legacy ?redirect alias, CONTRACTS §6 A3)', () => {
  it('reads ?next', () => {
    expect(nextFromSearch(new URLSearchParams('next=%2Fworker%2Fjobs%2F7'))).toBe('/worker/jobs/7');
  });

  it('reads ?redirect when there is no ?next', () => {
    expect(nextFromSearch(new URLSearchParams('redirect=/employer/browse-workers'))).toBe('/employer/browse-workers');
  });

  it('prefers ?next when both are present', () => {
    expect(nextFromSearch(new URLSearchParams('redirect=/employer/jobs&next=/worker/jobs'))).toBe('/worker/jobs');
  });

  it('validates the alias the same way', () => {
    expect(nextFromSearch(new URLSearchParams('redirect=https://evil.example'))).toBeNull();
    expect(nextFromSearch(new URLSearchParams('redirect=//evil.example'))).toBeNull();
  });

  it('does not fall back to ?redirect when ?next is present but unsafe', () => {
    expect(nextFromSearch(new URLSearchParams('next=//evil.example&redirect=/worker/jobs'))).toBeNull();
  });
});

describe('intentFromNext', () => {
  it('reads the side from a safe /worker or /employer path only', () => {
    expect(intentFromNext('/worker/jobs/abc')).toBe('worker');
    expect(intentFromNext('/worker')).toBe('worker');
    expect(intentFromNext('/employer/browse-workers')).toBe('employer');
    expect(intentFromNext('/employer?tab=1')).toBe('employer');
    expect(intentFromNext('/workers-of-the-world')).toBeNull();
    expect(intentFromNext('/jobs')).toBeNull();
    expect(intentFromNext('//evil.example/worker/x')).toBeNull();
    expect(intentFromNext('/worker/signup')).toBeNull();
    expect(intentFromNext(null)).toBeNull();
  });
});

describe('intent and destination', () => {
  it('only accepts worker or employer', () => {
    expect(parseIntent('worker')).toBe('worker');
    expect(parseIntent('employer')).toBe('employer');
    expect(parseIntent('admin')).toBeNull();
    expect(parseIntent(null)).toBeNull();
  });

  it('goes to next, else the role dashboard', () => {
    expect(postAuthPath('worker', '/worker/jobs/1')).toBe('/worker/jobs/1');
    expect(postAuthPath('employer', null)).toBe('/employer/dashboard');
    expect(postAuthPath('admin', 'https://evil.example')).toBe('/admin/dashboard');
  });
});
