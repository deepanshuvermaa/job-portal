import SOURCE from '../../public/sw.js?raw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** public/sw.js, run against a fake service-worker global so its fetch handler can be driven directly. */
const SCOPE = 'https://localjobs.test/';

type FetchEvent = { request: { method: string; mode: string; url: string }; respondWith: (p: Promise<Response>) => void };

function loadWorker({ shell, network }: { shell: Response | undefined; network: () => Promise<Response> }) {
  const handlers: Record<string, (event: FetchEvent) => void> = {};
  const self = {
    registration: { scope: SCOPE },
    location: { origin: 'https://localjobs.test' },
    addEventListener: (type: string, handler: (event: FetchEvent) => void) => (handlers[type] = handler),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const caches = { match: vi.fn(async (url: string) => (url === `${SCOPE}index.html` ? shell : undefined)), open: vi.fn(), keys: vi.fn(async () => []) };
  const fetch = vi.fn(network);
  new Function('self', 'caches', 'fetch', SOURCE)(self, caches, fetch);
  const navigate = (path = 'jobs') => {
    let response: Promise<Response> | undefined;
    handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: `${SCOPE}${path}` }, respondWith: (p) => (response = p) });
    return response;
  };
  return { navigate, fetch, handlers };
}

const settled = async <T>(promise: Promise<T>) => {
  let value: T | 'pending' = 'pending';
  void promise.then((v) => (value = v));
  await vi.advanceTimersByTimeAsync(0);
  return value;
};

describe('sw.js navigations (m2)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('serves the cached shell when the network hangs, instead of waiting forever', async () => {
    const shell = new Response('shell');
    const { navigate } = loadWorker({ shell, network: () => new Promise(() => undefined) });
    const response = navigate()!;
    expect(await settled(response)).toBe('pending');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await settled(response)).toBe(shell);
  });

  it('uses the network when it answers in time', async () => {
    const fresh = new Response('fresh');
    const { navigate } = loadWorker({ shell: new Response('shell'), network: async () => fresh });
    expect(await settled(navigate()!)).toBe(fresh);
  });

  it('falls back to the shell at once when the network fails', async () => {
    const shell = new Response('shell');
    const { navigate } = loadWorker({ shell, network: async () => Promise.reject(new TypeError('offline')) });
    expect(await settled(navigate()!)).toBe(shell);
  });

  it('keeps waiting for a slow network when there is no cached shell to fall back to', async () => {
    let answer: (r: Response) => void = () => undefined;
    const fresh = new Response('fresh');
    const { navigate } = loadWorker({ shell: undefined, network: () => new Promise((resolve) => (answer = resolve)) });
    const response = navigate()!;
    await vi.advanceTimersByTimeAsync(8000);
    expect(await settled(response)).toBe('pending');
    answer(fresh);
    expect(await settled(response)).toBe(fresh);
  });

  it('never handles API calls', () => {
    const { handlers, fetch } = loadWorker({ shell: new Response('shell'), network: async () => new Response('x') });
    const respondWith = vi.fn();
    handlers.fetch({ request: { method: 'GET', mode: 'cors', url: `${SCOPE}api/jobs` }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  // Same origin now (D2): a cached API answer would be served to the next user on the device.
  it.each([
    ['GET', 'cors', 'api/billing/status'],
    ['GET', 'cors', 'api'],
    ['GET', 'cors', 'health'],
    ['GET', 'cors', 'ready'],
    ['GET', 'cors', 'health?probe=1'],
    ['GET', 'navigate', 'api/invoices/42/pdf'],
    ['GET', 'navigate', 'health'],
    ['GET', 'navigate', 'ready'],
    ['POST', 'cors', 'api/auth/logout'],
  ])('leaves %s %s /%s to the network, untouched', (method, mode, path) => {
    const { handlers, fetch } = loadWorker({ shell: new Response('shell'), network: async () => new Response('x') });
    const respondWith = vi.fn();
    handlers.fetch({ request: { method, mode, url: `${SCOPE}${path}` }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['healthy-living', 'apiary', 'ready-to-work'])('still serves the page /%s (only exact API prefixes are bypassed)', (path) => {
    const { navigate } = loadWorker({ shell: new Response('shell'), network: async () => new Response('x') });
    expect(navigate(path)).toBeInstanceOf(Promise);
  });
});
