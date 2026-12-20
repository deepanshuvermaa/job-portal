import { afterEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
vi.mock('@sentry/browser', () => sentry);

// The module keeps its reporting state, so each test loads a fresh copy.
async function load() {
  vi.resetModules();
  return import('./errorReporting');
}

afterEach(() => {
  sentry.init.mockReset();
  sentry.captureException.mockReset();
});

describe('scrubPhones', () => {
  it.each([
    ['call 9876543210 now', 'call [phone] now'],
    ['+919876543210', '[phone]'],
    ['+91 98765-43210', '[phone]'],
    ['09876543210', '[phone]'],
    ['/api/users/9876543210/x', '/api/users/[phone]/x'],
    ['9876543210,9876543211', '[phone],[phone]'],
  ])('scrubs %s', async (input, expected) => {
    const { scrubPhones } = await load();
    expect(scrubPhones(input)).toBe(expected);
  });

  it.each(['id 123456789012', '5876543210', '98765432101', 'ts 1734567890123'])('leaves %s alone', async (input) => {
    const { scrubPhones } = await load();
    expect(scrubPhones(input)).toBe(input);
  });
});

describe('scrubEvent', () => {
  it('scrubs the message, exception values, request and breadcrumbs', async () => {
    const { scrubEvent } = await load();
    const event = scrubEvent({
      message: 'otp for 9876543210',
      exception: { values: [{ value: 'user 9876543210 not found' }] },
      request: { url: 'https://x.in/p?phone=9876543210', query_string: 'phone=9876543210' },
      breadcrumbs: [{ message: 'typed 9876543210', data: { url: '/api/9876543210', status: 404 } }],
    });
    expect(JSON.stringify(event)).not.toMatch(/9876543210/);
    expect(event.breadcrumbs?.[0].data?.status).toBe(404);
  });
});

describe('reporting lifecycle', () => {
  it('does nothing without a DSN', async () => {
    const mod = await load();
    await mod.initErrorReporting({ MODE: 'production' });
    mod.reportError(new Error('x'));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('starts without PII or tracing and flushes errors raised while loading', async () => {
    const mod = await load();
    const ready = mod.initErrorReporting({ MODE: 'production', VITE_SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1' });
    const early = new Error('early');
    mod.reportError(early, { boundary: 'app' });
    await ready;
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dataCollection: expect.objectContaining({ userInfo: false, cookies: false, urlQueryParams: false }),
        tracesSampleRate: 0,
        environment: 'production',
      })
    );
    expect(sentry.captureException).toHaveBeenCalledWith(early, { tags: { boundary: 'app' } });
  });
});

describe('isChunkLoadError', () => {
  it('recognises the browsers’ missing-chunk errors only', async () => {
    const { isChunkLoadError } = await load();
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
  });
});

describe('reloadOnce', () => {
  function storage() {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  }

  it('reloads once, then not again within the cooldown, then again after it', async () => {
    const { reloadOnce } = await load();
    const store = storage();
    const reload = vi.fn();
    expect(reloadOnce({ now: 1_000_000, storage: store, online: true, reload })).toBe(true);
    expect(reloadOnce({ now: 1_005_000, storage: store, online: true, reload })).toBe(false);
    expect(reloadOnce({ now: 1_011_000, storage: store, online: true, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads offline', async () => {
    const { reloadOnce } = await load();
    const reload = vi.fn();
    expect(reloadOnce({ now: 1, storage: storage(), online: false, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
