/**
 * Optional crash reporting. It is active only when VITE_SENTRY_DSN is set at build time.
 *
 * The SDK is imported lazily, so it never weighs on the entry chunk. Errors raised while it loads
 * are buffered and sent once it is ready.
 *
 * Phone numbers are scrubbed from every event: accounts are keyed on phone numbers, and one must
 * never leave the device inside a crash report.
 */

type Context = Record<string, string>;
type Reporter = (error: unknown, context?: Context) => void;

interface ReportingEnv {
  MODE: string;
  VITE_SENTRY_DSN?: string;
  VITE_RELEASE?: string;
}

interface ScrubbableBreadcrumb {
  message?: string;
  data?: Record<string, unknown>;
}

interface ScrubbableEvent {
  message?: string;
  exception?: { values?: Array<{ value?: string }> };
  request?: { url?: string; query_string?: unknown };
  breadcrumbs?: ScrubbableBreadcrumb[];
}

// Indian mobile numbers, with or without +91 / 91 / 0 in front. No lookbehind: it is a syntax
// error on iOS Safari before 16.4, and this module loads on every page.
const PHONE = /(^|\D)((?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5})(?!\d)/g;
const MAX_PENDING = 20;

let state: 'off' | 'loading' | 'on' = 'off';
let send: Reporter | null = null;
const pending: Array<[unknown, Context | undefined]> = [];

export function scrubPhones(text: string): string {
  return text.replace(PHONE, '$1[phone]');
}

export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(crumb: B): B {
  if (crumb.message) crumb.message = scrubPhones(crumb.message);
  for (const [key, value] of Object.entries(crumb.data ?? {})) {
    if (typeof value === 'string' && crumb.data) crumb.data[key] = scrubPhones(value);
  }
  return crumb;
}

export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  if (event.message) event.message = scrubPhones(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubPhones(ex.value);
  }
  if (event.request?.url) event.request.url = scrubPhones(event.request.url);
  if (event.request && typeof event.request.query_string === 'string') {
    event.request.query_string = scrubPhones(event.request.query_string);
  }
  event.breadcrumbs?.forEach(scrubBreadcrumb);
  return event;
}

/** Report an error; a no-op unless reporting is configured. Never throws. */
export function reportError(error: unknown, context?: Context): void {
  if (state === 'on' && send) send(error, context);
  else if (state === 'loading' && pending.length < MAX_PENDING) pending.push([error, context]);
}

/** Load and start the SDK when a DSN is configured. A failed load only switches reporting off. */
export async function initErrorReporting(env: ReportingEnv = import.meta.env): Promise<void> {
  const dsn = env.VITE_SENTRY_DSN?.trim();
  if (!dsn || state !== 'off') return;
  state = 'loading';
  try {
    const { startSentry } = await import('./sentryClient');
    send = startSentry({
      dsn,
      environment: env.MODE,
      release: env.VITE_RELEASE || undefined,
      // Collect nothing about the person or their requests; the scrubbers catch what remains.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      beforeSend: (event) => scrubEvent(event),
      beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    });
    state = 'on';
    for (const [error, context] of pending.splice(0)) send(error, context);
  } catch {
    // Reporting must never break the app; carry on without it.
    state = 'off';
    pending.length = 0;
  }
}

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

/** True when a lazy route's file is gone, typically because a new deploy replaced it. */
export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'ChunkLoadError' || CHUNK_ERROR.test(error.message));
}

const RELOAD_KEY = 'lj:chunk-reload-at';
const RELOAD_COOLDOWN_MS = 10_000;

interface ReloadDeps {
  now?: number;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  online?: boolean;
  reload?: () => void;
}

/**
 * Reload onto the new build, at most once per cooldown so a chunk that is really missing cannot
 * loop. Offline, a reload would only show the browser's error page, so it is skipped. Returns
 * whether a reload was started.
 */
export function reloadOnce(deps: ReloadDeps = {}): boolean {
  const {
    now = Date.now(),
    storage = window.sessionStorage,
    online = window.navigator.onLine,
    reload = () => window.location.reload(),
  } = deps;
  if (!online) return false;
  const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
  if (now - last < RELOAD_COOLDOWN_MS) return false;
  storage.setItem(RELOAD_KEY, String(now));
  reload();
  return true;
}
