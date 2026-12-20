import { describe, expect, it, vi } from 'vitest';
import { gracefulShutdown } from './lifecycle';

const log = { info: vi.fn(), error: vi.fn() };
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('gracefulShutdown', () => {
  it('stops each part in order, one after another, then exits 0', async () => {
    const order: string[] = [];
    const part = (name: string) => ({ name, stop: async () => { order.push(`${name}:start`); await flush(); order.push(`${name}:done`); } });
    const exit = vi.fn();
    gracefulShutdown([part('http'), part('scheduler'), part('db')], { log, exit })('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(order).toEqual(['http:start', 'http:done', 'scheduler:start', 'scheduler:done', 'db:start', 'db:done']);
  });

  it('keeps going past a part that fails, so the pool still closes, and exits 1', async () => {
    const db = vi.fn(async () => undefined);
    const exit = vi.fn();
    gracefulShutdown([{ name: 'scheduler', stop: async () => { throw new Error('boom'); } }, { name: 'db', stop: db }], { log, exit })('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(db).toHaveBeenCalled();
  });

  it('ignores a second signal while stopping', async () => {
    const stop = vi.fn(async () => undefined);
    const exit = vi.fn();
    const shutdown = gracefulShutdown([{ name: 'http', stop }], { log, exit });
    shutdown('SIGTERM');
    shutdown('SIGINT');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledTimes(1));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('exits 1 when a part hangs past the deadline, before the platform kills the process', async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      gracefulShutdown([{ name: 'scheduler', stop: () => new Promise<void>(() => undefined) }], { log, exit, timeoutMs: 1000 })('SIGTERM');
      await vi.advanceTimersByTimeAsync(999);
      expect(exit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
