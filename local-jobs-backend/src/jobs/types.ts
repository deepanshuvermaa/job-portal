import type { Executor } from '../platform/db/db';
import type { logger } from '../platform/logger';

export interface JobContext {
  db: Executor;
  log: typeof logger;
  /** The moment the run started; jobs use it instead of reading the clock, so tests can fix time. */
  now: Date;
  /** The period this run covers, from `JobDefinition.period(now)`. */
  periodKey: string;
}

/**
 * A scheduled job (WAVE2_DESIGN §5). The worker loads every `src/jobs/*.job.ts` default export,
 * runs it on `schedule` (cron, Asia/Kolkata) and claims (name, periodKey) in `job_runs` first,
 * so a period runs once even with several worker instances. `run` must be safe to retry.
 */
export interface JobDefinition {
  /** Unique, kebab-case; matches the file name. */
  name: string;
  schedule: string;
  /** The run's period, e.g. '2026-12-20' for a daily job or the minute ('2026-12-20T09:30') for a frequent one. */
  period: (now: Date) => string;
  run: (ctx: JobContext) => Promise<void>;
}
