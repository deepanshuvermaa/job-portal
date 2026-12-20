import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceWorkerEnv } from './serviceWorker';

const ORIGIN = 'https://localjobs.test';
const ENTRY = '/assets/index-NEW.js';
const shellWith = (entry: string) => `<!doctype html><script type="module" crossorigin src="${entry}"></script>`;

class FakeWorker extends EventTarget {
  state = 'installing';
  postMessage = vi.fn();
  install() {
    this.state = 'installed';
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  found(worker: FakeWorker) {
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
  }
}

function setUp({ controlled, caches = {} as Record<string, string> }: { controlled: boolean; caches?: Record<string, string> }) {
  const registration = new FakeRegistration();
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? ({} as ServiceWorker) : null,
    register: vi.fn(async () => registration),
  });
  const reload = vi.fn();
  const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response(''));
  document.body.innerHTML = `<script type="module" src="${ENTRY}"></script>`;
  const cacheStorage = {
    keys: vi.fn(async () => Object.keys(caches)),
    open: vi.fn(async (name: string) => ({
      match: async (url: string) => (url === `${ORIGIN}/index.html` ? new Response(caches[name]) : undefined),
    })),
  };
  const env = {
    container: container as unknown as ServiceWorkerContainer,
    win: {
      location: { href: `${ORIGIN}/auth/phone`, reload } as unknown as Location,
      performance: {
        getEntriesByType: () => [
          { name: `${ORIGIN}/assets/index-NEW.js` },
          { name: `${ORIGIN}/assets/vendor-react-1.js` },
          { name: `${ORIGIN}/assets/vendor-react-1.js` },
          { name: 'https://api.localjobs.test/api/auth/me' },
          { name: `${ORIGIN}/logo.svg` },
        ],
      } as unknown as Performance,
      fetch: fetch as unknown as typeof window.fetch,
      document,
    },
    cacheStorage: cacheStorage as unknown as CacheStorage,
    base: '/',
  } satisfies ServiceWorkerEnv;
  const takeControl = () => {
    container.controller = {} as ServiceWorker;
    container.dispatchEvent(new Event('controllerchange'));
  };
  return { env, registration, reload, fetch, takeControl };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('setUpServiceWorker', () => {
  let sw: typeof import('./serviceWorker');
  beforeEach(async () => {
    vi.resetModules();
    sw = await import('./serviceWorker');
  });

  it('does not reload on the first install, and caches what the page already loaded', async () => {
    const { env, reload, fetch, takeControl } = setUp({ controlled: false });
    await sw.setUpServiceWorker(env);
    takeControl();
    await flush();
    expect(reload).not.toHaveBeenCalled();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([`${ORIGIN}/assets/index-NEW.js`, `${ORIGIN}/assets/vendor-react-1.js`]);
  });

  it('asks before switching to a new version, then reloads once when the user agrees', async () => {
    const { env, registration, reload, takeControl } = setUp({
      controlled: true,
      caches: { 'localjobs-old': shellWith(ENTRY), 'localjobs-new': shellWith('/assets/index-NEWER.js') },
    });
    const prompt = vi.fn();
    sw.onUpdateAvailable(prompt);
    await sw.setUpServiceWorker(env);
    const worker = new FakeWorker();
    registration.found(worker);
    worker.install();
    await flush();

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).not.toHaveBeenCalled();
    prompt.mock.calls[0][0]();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    takeControl();
    takeControl();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('switches quietly when the page already runs the waiting version (after a stale-chunk reload)', async () => {
    const { env, registration, reload, fetch, takeControl } = setUp({
      controlled: true,
      caches: { 'localjobs-old': shellWith('/assets/index-OLD.js'), 'localjobs-new': shellWith(ENTRY) },
    });
    const prompt = vi.fn();
    sw.onUpdateAvailable(prompt);
    const waiting = new FakeWorker();
    registration.waiting = waiting;
    await sw.setUpServiceWorker(env);
    await flush();

    expect(prompt).not.toHaveBeenCalled();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    takeControl();
    await flush();
    expect(reload).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalled();
  });

  it('falls back to asking when the cached shell cannot be read', async () => {
    const { env, registration } = setUp({ controlled: true });
    env.cacheStorage = { keys: async () => Promise.reject(new Error('denied')) } as unknown as CacheStorage;
    const prompt = vi.fn();
    sw.onUpdateAvailable(prompt);
    registration.waiting = new FakeWorker();
    await sw.setUpServiceWorker(env);
    await flush();
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('still reloads a controlled page when another tab switched versions', async () => {
    const { env, reload, takeControl } = setUp({ controlled: true });
    await sw.setUpServiceWorker(env);
    takeControl();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads for an update the user accepts later, after a quiet first install', async () => {
    const { env, registration, reload, takeControl } = setUp({
      controlled: false,
      caches: { 'localjobs-a': shellWith(ENTRY), 'localjobs-b': shellWith('/assets/index-NEWER.js') },
    });
    const prompt = vi.fn();
    sw.onUpdateAvailable(prompt);
    await sw.setUpServiceWorker(env);
    takeControl();
    expect(reload).not.toHaveBeenCalled();

    const worker = new FakeWorker();
    registration.found(worker);
    worker.install();
    await flush();
    prompt.mock.calls[0][0]();
    takeControl();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
