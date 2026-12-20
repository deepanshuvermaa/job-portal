/**
 * Runs due background tasks. A batch is leased for long enough to run every task in it at its worst case, and a task
 * that could no longer finish inside the lease is handed back instead of started, so no other runner can take a task
 * while it is still running (the #9 lesson). Only the holder of a task's current lease token records its outcome.
 */
import { sql } from 'kysely';
import type { Executor } from '../db/db';
import type { JsonValue } from '../db/database.types';
import type { logger } from '../logger';
import { reportError } from '../sentry';
import type { AnyTaskHandler, TaskKind, TaskResult } from './types';

export const BATCH_SIZE = 5;
/** The most any handler may declare as its `maxRunMs`. */
export const MAX_TASK_RUN_MS = 60_000;
const LEASE_MARGIN_MS = 30_000;
/** Covers a whole batch at its worst case, plus a margin for the runner's own queries. */
export const LEASE_MS = BATCH_SIZE * MAX_TASK_RUN_MS + LEASE_MARGIN_MS;
export const MAX_ATTEMPTS = 5;
/** Delay before attempt 2, 3, 4 and 5. */
export const BACKOFF_MINUTES = [1, 5, 30, 120] as const;
const MAX_ERROR_LENGTH = 1000;

export type TaskRegistry = ReadonlyMap<string, AnyTaskHandler>;

/** Checks the handler list once, when the worker loads it: a kind registered twice or a run bound above the lease is a bug. */
export function taskRegistry(handlers: readonly AnyTaskHandler[]): TaskRegistry {
  const registry = new Map<string, AnyTaskHandler>();
  for (const handler of handlers) {
    if (registry.has(handler.kind)) throw new Error(`background task "${handler.kind}" is registered twice`);
    if (!(handler.maxRunMs > 0 && handler.maxRunMs <= MAX_TASK_RUN_MS)) {
      throw new Error(`background task "${handler.kind}": maxRunMs must be between 1 and ${MAX_TASK_RUN_MS}`);
    }
    registry.set(handler.kind, handler);
  }
  return registry;
}

interface ClaimedTask {
  id: string;
  kind: TaskKind;
  payload: JsonValue;
  attempts: number;
  lease_token: string;
}

/** Leases up to one batch of due tasks of the registered kinds. SKIP LOCKED lets two runners take disjoint tasks. */
async function claim(db: Executor, now: Date, kinds: string[]): Promise<{ tasks: ClaimedTask[]; leaseEnd: Date }> {
  const leaseEnd = new Date(now.getTime() + LEASE_MS);
  const tasks = await db
    .updateTable('background_tasks')
    .set({ run_after: leaseEnd, lease_token: sql`gen_random_uuid()` })
    .where('id', 'in', qb =>
      qb
        .selectFrom('background_tasks')
        .select('id')
        .where('processed_at', 'is', null)
        .where('failed_at', 'is', null)
        .where('run_after', '<=', now)
        .where('kind', 'in', kinds)
        .orderBy('run_after')
        .limit(BATCH_SIZE)
        .forUpdate()
        .skipLocked(),
    )
    .returning(['id', 'kind', 'payload', 'attempts', 'lease_token'])
    .execute();
  return { tasks: tasks as ClaimedTask[], leaseEnd };
}

type Outcome = { result: TaskResult } | { error: string } | { release: true };

async function record(db: Executor, log: typeof logger, task: ClaimedTask, outcome: Outcome, at: Date): Promise<void> {
  const mine = db.updateTable('background_tasks').where('id', '=', task.id).where('lease_token', '=', task.lease_token);
  if ('release' in outcome || ('result' in outcome && outcome.result === 'continue')) {
    await mine.set({ run_after: at, lease_token: null }).execute();
  } else if ('result' in outcome) {
    await mine.set({ processed_at: at, lease_token: null, last_error: null }).execute();
  } else {
    const attempts = task.attempts + 1;
    const error = outcome.error.slice(0, MAX_ERROR_LENGTH);
    if (attempts >= MAX_ATTEMPTS) {
      const dead = await mine.set({ attempts, failed_at: at, lease_token: null, last_error: error }).executeTakeFirst();
      if (dead.numUpdatedRows > 0n) {
        // A task that gave up must be noticed: an error log, and Sentry through the same reporter as job failures.
        log.error({ taskId: task.id, kind: task.kind, attempts, error }, 'background task dead after its last attempt');
        reportError(new Error(`background task ${task.kind} ${task.id} is dead after ${attempts} attempts: ${error}`));
      }
    } else {
      const delay = BACKOFF_MINUTES[attempts - 1] ?? BACKOFF_MINUTES[BACKOFF_MINUTES.length - 1];
      await mine.set({ attempts, run_after: new Date(at.getTime() + delay * 60_000), lease_token: null, last_error: error }).execute();
    }
  }
}

export interface RunTasksDeps {
  db: Executor;
  log: typeof logger;
  registry: TaskRegistry;
  /** The wall clock; tests replace it to simulate slow tasks. */
  clock?: () => Date;
}

export interface RunSummary {
  claimed: number;
  done: number;
  failed: number;
  released: number;
}

/** Leases one batch and runs it. Never throws for a task's failure; that is recorded on the task. */
export async function runDueTasks(deps: RunTasksDeps): Promise<RunSummary> {
  const clock = deps.clock ?? (() => new Date());
  const summary: RunSummary = { claimed: 0, done: 0, failed: 0, released: 0 };
  const { tasks, leaseEnd } = await claim(deps.db, clock(), [...deps.registry.keys()]);
  summary.claimed = tasks.length;
  for (const task of tasks) {
    const handler = deps.registry.get(task.kind)!;
    const started = clock();
    let outcome: Outcome;
    if (leaseEnd.getTime() - started.getTime() < handler.maxRunMs) {
      // Starting now could outlive the lease and let another runner take the task while it still runs.
      outcome = { release: true };
      summary.released += 1;
    } else {
      const log = deps.log.child({ task: task.kind, taskId: task.id });
      try {
        outcome = { result: await handler.run({ db: deps.db, log, payload: task.payload as never, now: started }) };
        if (outcome.result === 'done') summary.done += 1;
      } catch (err) {
        log.error({ err }, 'background task failed');
        reportError(err);
        outcome = { error: err instanceof Error ? err.message : String(err) };
        summary.failed += 1;
      }
    }
    await record(deps.db, deps.log, task, outcome, clock());
  }
  return summary;
}
