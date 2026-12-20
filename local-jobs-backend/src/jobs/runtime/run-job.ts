import { sql } from 'kysely';
import type { Executor } from '../../platform/db/db';
import type { logger } from '../../platform/logger';
import { reportError } from '../../platform/sentry';
import type { JobDefinition } from '../types';

export interface RuntimeEnv {
  db: Executor;
  log: typeof logger;
}

export type RunOutcome = 'succeeded' | 'failed' | 'skipped';

const MAX_ERROR_LENGTH = 1000;

export const MAX_ATTEMPTS = 3;
const RETRY_AFTER = '15 minutes';
const STALE_AFTER = '2 hours';

/**
 * The insert is the lock: exactly one runtime wins a (job, period), whatever instance it is on.
 * A failed period may be re-claimed after RETRY_AFTER, up to MAX_ATTEMPTS, and a run left
 * `running` for STALE_AFTER (its worker died) may be taken over; the conditional upsert keeps
 * that race-free too.
 */
async function claim(db: Executor, name: string, periodKey: string): Promise<boolean> {
  const row = await db
    .insertInto('job_runs')
    .values({ job_name: name, period_key: periodKey })
    .onConflict(oc =>
      oc
        .columns(['job_name', 'period_key'])
        .doUpdateSet({
          status: 'running',
          started_at: sql`now()`,
          finished_at: null,
          error: null,
          attempts: sql`job_runs.attempts + 1`,
        })
        .where(eb =>
          eb.or([
            eb.and([
              eb('job_runs.status', '=', 'failed'),
              eb('job_runs.attempts', '<', MAX_ATTEMPTS),
              eb('job_runs.finished_at', '<', sql<Date>`now() - ${RETRY_AFTER}::interval`),
            ]),
            eb.and([
              eb('job_runs.status', '=', 'running'),
              eb('job_runs.started_at', '<', sql<Date>`now() - ${STALE_AFTER}::interval`),
            ]),
          ]),
        ),
    )
    .returning('job_name')
    .executeTakeFirst();
  return row !== undefined;
}

async function finish(db: Executor, name: string, periodKey: string, error: string | null): Promise<void> {
  await db
    .updateTable('job_runs')
    .set({ status: error === null ? 'succeeded' : 'failed', finished_at: new Date(), error })
    .where('job_name', '=', name)
    .where('period_key', '=', periodKey)
    .execute();
}

/**
 * Runs one job for the period containing `now`. A failed period is retried at most MAX_ATTEMPTS
 * times, RETRY_AFTER apart, so a transient outage heals but a poison job cannot hammer a provider
 * every tick. Never throws; the outcome is the return value and the row.
 */
export async function runJob(def: JobDefinition, env: RuntimeEnv, now: Date = new Date()): Promise<RunOutcome> {
  const periodKey = def.period(now);
  const log = env.log.child({ job: def.name, period: periodKey });
  try {
    if (!(await claim(env.db, def.name, periodKey))) return 'skipped';
  } catch (err) {
    log.error({ err }, 'could not claim job period');
    return 'failed';
  }
  try {
    await def.run({ db: env.db, log, now, periodKey });
    await finish(env.db, def.name, periodKey, null);
    log.info('job succeeded');
    return 'succeeded';
  } catch (err) {
    log.error({ err }, 'job failed');
    reportError(err);
    const message = err instanceof Error ? err.message : String(err);
    await finish(env.db, def.name, periodKey, message.slice(0, MAX_ERROR_LENGTH)).catch(recordErr =>
      log.error({ err: recordErr }, 'could not record job failure'),
    );
    return 'failed';
  }
}
