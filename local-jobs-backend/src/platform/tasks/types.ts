import type { Executor } from '../db/db';
import type { logger } from '../logger';

/**
 * Every background task kind and its payload. This is the contract `enqueueTask` is typed against: add a line here
 * for a new kind, then register its handler in src/jobs/task-handlers.ts. Payloads are JSON; keep them to ids.
 */
export interface TaskPayloads {
  /** A job went live: alert its instant subscribers and best matches (#7). */
  job_published: { jobId: string };
  /** A worker uploaded the front of their Aadhaar: read the last four digits (#16). `ref` is the stored `cld:` reference. */
  aadhaar_ocr: { userId: string; ref: string };
}

export type TaskKind = keyof TaskPayloads;

export interface TaskContext<K extends TaskKind> {
  db: Executor;
  log: typeof logger;
  payload: TaskPayloads[K];
  /** When the runner started this task; handlers use it instead of reading the clock. */
  now: Date;
}

/**
 * `done` finishes the task. `continue` means the handler did one bounded slice of a large job and wants to be called
 * again soon; it does not count as a failed attempt. A thrown error is retried with backoff.
 */
export type TaskResult = 'done' | 'continue';

export interface TaskHandler<K extends TaskKind = TaskKind> {
  kind: K;
  /**
   * The longest one call may take, timeouts of outside calls included. The runner never starts a task it could not
   * finish before its lease ends, so this must be a true upper bound; it may be at most MAX_TASK_RUN_MS.
   */
  maxRunMs: number;
  /** Must be safe to run twice: a runner that dies after the work but before recording it leaves the task pending. */
  run(ctx: TaskContext<K>): Promise<TaskResult>;
}

/** A handler of any one kind: what the registry holds. Distributes over the kinds, so each keeps its own payload type. */
export type AnyTaskHandler = { [K in TaskKind]: TaskHandler<K> }[TaskKind];

/** Ties a handler to its kind, so `payload` is typed. */
export const defineTask = <K extends TaskKind>(handler: TaskHandler<K>): TaskHandler<K> => handler;
