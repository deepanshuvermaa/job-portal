import { afterEach, describe, expect, it, vi } from 'vitest';
import { enqueue, QUEUE_MAX_PENDING, whenIdle } from './queue';
import { logger } from './logger';

afterEach(async () => {
  await whenIdle();
  vi.restoreAllMocks();
});

describe('the in-process queue is bounded (#16)', () => {
  it('drops new tasks once the backlog is full, logs it, and keeps the queued ones', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const ran: number[] = [];
    // The first task blocks the drain, so everything after it waits in the backlog.
    expect(enqueue('block', () => gate)).toBe(true);
    for (let i = 0; i < QUEUE_MAX_PENDING; i++) expect(enqueue('fill', async () => void ran.push(i))).toBe(true);
    expect(enqueue('overflow', async () => void ran.push(-1))).toBe(false);
    expect(enqueue('overflow', async () => void ran.push(-2))).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    release();
    await whenIdle();
    expect(ran).toHaveLength(QUEUE_MAX_PENDING);
    expect(ran).not.toContain(-1);
  });

  it('accepts work again once the backlog drains', async () => {
    let ran = false;
    expect(enqueue('later', async () => void (ran = true))).toBe(true);
    await whenIdle();
    expect(ran).toBe(true);
  });
});
