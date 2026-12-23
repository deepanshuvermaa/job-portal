import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

// server.ts is the one-service entry (D1): API always, scheduler + background tasks unless RUN_WORKER=false.
const events: string[] = [];
const httpServer = { close: vi.fn((cb: (err?: Error) => void) => { events.push('http:close'); cb(); }), closeIdleConnections: vi.fn() };
const app = { listen: vi.fn((_port: number, cb: () => void) => { events.push('listen'); cb(); return httpServer; }) };
const scheduler = { stop: vi.fn(async () => { events.push('scheduler:stop'); }) };
const startBackground = vi.fn(async () => { events.push('background'); return scheduler; });
const config = { PORT: 0, NODE_ENV: 'test', RUN_WORKER: true, SITE_DIR: '/nonexistent-site-dir' };
const existsSync = vi.fn(() => false);
const assertLeastPrivilegeRole = vi.fn(async () => { events.push('role-check'); });

vi.mock('../../app', () => ({ default: app }));
vi.mock('../../background', () => ({ startBackground }));
vi.mock('../config', () => ({ config, isProduction: () => config.NODE_ENV === 'production' }));
vi.mock('../db/db', () => ({ db: { destroy: vi.fn(async () => { events.push('db:destroy'); }) } }));
vi.mock('../db/role-check', () => ({ assertLeastPrivilegeRole }));
vi.mock('../queue', () => ({ whenIdle: vi.fn(async () => { events.push('queue:idle'); }) }));
vi.mock('../logger', () => ({ logger: { info: vi.fn(), error: vi.fn(), fatal: vi.fn(), warn: vi.fn() } }));
vi.mock('../sentry', () => ({ initSentry: vi.fn(() => events.push('sentry')) }));
vi.mock('node:fs', async importOriginal => ({ ...(await importOriginal<typeof import('node:fs')>()), existsSync }));

const handlers = new Map<string, (...args: unknown[]) => void>();
let exit: MockInstance<typeof process.exit>;

beforeEach(() => {
  vi.resetModules();
  events.length = 0;
  handlers.clear();
  Object.assign(config, { NODE_ENV: 'test', RUN_WORKER: true });
  existsSync.mockReturnValue(false);
  assertLeastPrivilegeRole.mockImplementation(async () => { events.push('role-check'); });
  startBackground.mockClear();
  app.listen.mockClear();
  vi.spyOn(process, 'on').mockImplementation(((event: string, fn: (...args: unknown[]) => void) => {
    handlers.set(event, fn);
    return process;
  }) as typeof process.on);
  exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
});
afterEach(() => vi.restoreAllMocks());

const boot = async () => {
  await import('../../server');
  await vi.waitFor(() => expect(events.length).toBeGreaterThan(1));
  await new Promise(resolve => setTimeout(resolve, 10));
};

describe('one process: API, scheduler and background tasks (D1)', () => {
  it('listens, then starts the scheduler in-process; Sentry starts once', async () => {
    await boot();
    expect(events).toEqual(['sentry', 'listen', 'background']);
    expect(startBackground).toHaveBeenCalledTimes(1);
  });

  it('runs the API alone when RUN_WORKER=false (for extra replicas)', async () => {
    config.RUN_WORKER = false;
    await boot();
    expect(events).toEqual(['sentry', 'listen']);
    expect(startBackground).not.toHaveBeenCalled();
  });

  it('on SIGTERM stops taking requests, then the scheduler, then queued work, then the pool, and exits 0', async () => {
    await boot();
    events.length = 0;
    handlers.get('SIGTERM')?.('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(events).toEqual(['http:close', 'scheduler:stop', 'queue:idle', 'db:destroy']);
  });

  it('refuses to start in production when the web app is not in SITE_DIR', async () => {
    config.NODE_ENV = 'production';
    await import('../../server');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(app.listen).not.toHaveBeenCalled();
  });

  it('starts in production once SITE_DIR has index.html', async () => {
    config.NODE_ENV = 'production';
    existsSync.mockReturnValue(true);
    await boot();
    expect(existsSync).toHaveBeenCalledWith(path.join('/nonexistent-site-dir', 'index.html'));
    expect(events).toEqual(['sentry', 'role-check', 'listen', 'background']);
  });

  it('refuses to start in production when DATABASE_URL is the owner or a superuser (R3)', async () => {
    config.NODE_ENV = 'production';
    existsSync.mockReturnValue(true);
    assertLeastPrivilegeRole.mockRejectedValueOnce(new Error('DATABASE_URL connects as "postgres", a superuser.'));
    await import('../../server');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(app.listen).not.toHaveBeenCalled();
  });

  it('skips the role check outside production (local and test databases run as the owner)', async () => {
    await boot();
    expect(assertLeastPrivilegeRole).not.toHaveBeenCalled();
  });
});
