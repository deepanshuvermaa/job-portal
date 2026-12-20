type ApplyUpdate = () => void;

let pendingUpdate: ApplyUpdate | null = null;
const listeners = new Set<(apply: ApplyUpdate) => void>();

/** public/sw.js names its cache `localjobs-<build id>`; CacheStorage lists caches oldest first. */
const CACHE_PREFIX = 'localjobs-';

/** What the worker set-up touches, so tests can run it without a real browser. */
export interface ServiceWorkerEnv {
  container: ServiceWorkerContainer;
  win: Pick<Window, 'location' | 'performance' | 'fetch' | 'document'>;
  cacheStorage?: CacheStorage;
  base: string;
}

function announce(worker: ServiceWorker, onApply: () => void) {
  pendingUpdate = () => {
    onApply();
    worker.postMessage({ type: 'SKIP_WAITING' });
  };
  listeners.forEach((listener) => listener(pendingUpdate as ApplyUpdate));
}

/** Subscribe to "a new version is installed and waiting"; called at once if one already is. */
export function onUpdateAvailable(listener: (apply: ApplyUpdate) => void): () => void {
  listeners.add(listener);
  if (pendingUpdate) listener(pendingUpdate);
  return () => listeners.delete(listener);
}

/**
 * True when the newest cached shell (the waiting worker's) loads the same entry script as this page.
 * That happens after a stale-chunk reload: the page already runs the new build under the old worker,
 * so asking the user to "refresh" again would only cost a second download.
 */
async function pageRunsNewestShell({ win, cacheStorage, base }: ServiceWorkerEnv): Promise<boolean> {
  const entry = win.document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!entry || !cacheStorage) return false;
  try {
    const names = (await cacheStorage.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
    const newest = names[names.length - 1];
    if (!newest) return false;
    const shell = await (await cacheStorage.open(newest)).match(new URL(`${base}index.html`, win.location.href).href);
    return Boolean(shell && (await shell.text()).includes(`src="${entry}"`));
  } catch {
    return false;
  }
}

/**
 * Files this page loaded before a worker controlled it never went through the worker, so they are not in
 * its cache and the app would not open offline. Fetching them again through the worker stores them; they
 * come from the HTTP cache (hashed files are immutable), so this costs no network.
 */
async function warmCache({ win, base }: ServiceWorkerEnv) {
  const assets = new URL(`${base}assets/`, win.location.href).href;
  const urls = new Set(
    win.performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((url) => url.startsWith(assets))
  );
  await Promise.all([...urls].map((url) => win.fetch(url).catch(() => undefined)));
}

/**
 * Wires the page to its worker:
 * - the first install takes control quietly (no reload: the user may be typing), then caches what the page loaded;
 * - a new version waits until the user taps "refresh", then every open tab reloads onto it;
 * - a page that already runs the new version (after a stale-chunk reload) switches without asking.
 */
export async function setUpServiceWorker(env: ServiceWorkerEnv): Promise<void> {
  const { container, win, base } = env;
  let controlled = Boolean(container.controller);
  let updateRequested = false;
  let silentSwitch = false;
  let reloading = false;

  container.addEventListener('controllerchange', () => {
    if (silentSwitch || (!controlled && !updateRequested)) {
      silentSwitch = false;
      controlled = true;
      void warmCache(env);
      return;
    }
    if (reloading) return;
    reloading = true;
    win.location.reload();
  });

  const registration = await container.register(`${base}sw.js`, { scope: base }).catch(() => null);
  if (!registration) return;

  const offer = async (worker: ServiceWorker) => {
    if (await pageRunsNewestShell(env)) {
      silentSwitch = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    announce(worker, () => {
      updateRequested = true;
    });
  };

  if (registration.waiting && container.controller) void offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      // With no controller this is the first install, which activates without asking.
      if (installing.state === 'installed' && container.controller) void offer(installing);
    });
  });
}

/** Registers the worker under the deploy base, so sub-path deploys (e.g. /local-job-portal/) work. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    void setUpServiceWorker({
      container: navigator.serviceWorker,
      win: window,
      cacheStorage: 'caches' in window ? window.caches : undefined,
      base: import.meta.env.BASE_URL,
    });
  });
}

/** The registered worker, or null in dev builds and browsers without service workers. Push needs it. */
export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)) ?? null;
}
