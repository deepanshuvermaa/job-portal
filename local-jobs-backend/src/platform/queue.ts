/**
 * A minimal in-process background queue for side effects that must not fail or slow a request
 * (in-app notifications). Tasks run one at a time in arrival order; failures are logged.
 * Work is lost on restart, which is acceptable for these best-effort tasks; anything that must
 * survive goes through the database outbox instead (OCR does, #16).
 *
 * The backlog is bounded (#16): when the drain falls behind (a slow or stalled database) new tasks
 * are dropped and logged rather than growing memory until the process dies.
 */
import { logger } from './logger';

type Task = { name: string; run: () => Promise<void> };

/** Tasks waiting behind the one that is running. */
export const QUEUE_MAX_PENDING = 1000;

const pending: Task[] = [];
let running: Promise<void> | null = null;
/** Drops since the backlog last had room, so a flood logs once, not once per task. */
let dropped = 0;
const idleHooks: Array<() => Promise<void>> = [];

async function drain(): Promise<void> {
  for (let task = pending.shift(); task; task = pending.shift()) {
    try {
      await task.run();
    } catch (err) {
      logger.error({ err, task: task.name }, 'background task failed');
    }
  }
  running = null;
}

/** Queues a task; returns false, and does nothing, when the backlog is full. */
export function enqueue(name: string, run: () => Promise<void>): boolean {
  if (pending.length >= QUEUE_MAX_PENDING) {
    if (dropped++ === 0) logger.warn({ task: name, backlog: pending.length }, 'background queue full: dropping tasks');
    return false;
  }
  if (dropped > 0) {
    logger.warn({ dropped }, 'background queue has room again');
    dropped = 0;
  }
  pending.push({ name, run });
  running ??= drain();
  return true;
}

/** Work buffered elsewhere (batched view counts) that `whenIdle` must write out first. */
export function onIdle(flush: () => Promise<void>): void {
  idleHooks.push(flush);
}

/** Flushes buffered work, then resolves once every queued task has finished (tests, shutdown). */
export async function whenIdle(): Promise<void> {
  for (const flush of idleHooks) await flush();
  while (running) await running;
}
