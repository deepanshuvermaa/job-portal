import type { Executor } from '../../platform/db/db';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { enqueueTask } from '../../platform/tasks/enqueue';
import { defineTask, type TaskResult } from '../../platform/tasks/types';
import * as repo from './repository';

/** How far from a worker's profile location a job still counts as "near". Alert preferences have no radius setting yet. */
export const INSTANT_ALERT_RADIUS_KM = 25;
/** Beyond this many instant alerts in an IST day, the worker waits for the digest instead of being pinged all day. */
export const INSTANT_ALERT_DAILY_CAP = 5;

/** A published job also goes to the best of the workers it matches, subscribed or not (CONTRACTS A27). */
export const MATCH_ALERT_MIN_SCORE = 70;
export const MATCH_ALERT_TOP = 20;
/** How far down the ranking to look for workers who have not opted out, so a few opt-outs do not shrink the top 20. */
const MATCH_ALERT_SCAN = 100;

/** Subscribers alerted per transaction, so a city with thousands of subscribers never holds one long transaction. */
export const FAN_OUT_BATCH = 200;
/** One task call stops starting batches after this long and asks to be called again; well inside its maxRunMs. */
const FAN_OUT_SLICE_MS = 20_000;

/**
 * Call it with the transaction that makes a job `open` (employer post or reopen, template, admin approval or restore).
 * It only records a `job_published` background task, so the alerts exist if and only if the job went live, and the
 * request takes no global lock and does no fan-out (#7). The worker runs fanOutJobAlerts.
 */
export async function onJobPublished(trx: Executor, job: { id: string }): Promise<void> {
  await enqueueTask(trx, 'job_published', { jobId: job.id });
}

async function enqueueAlerts(trx: Executor, job: { id: string; title: string; city: string }, recipients: repo.InstantRecipient[]): Promise<void> {
  for (const match of recipients) {
    await enqueueNotification(trx, {
      userId: match.user_id,
      template: 'job_alert_instant',
      params: { jobId: job.id, jobTitle: job.title, city: job.city, distanceKm: match.distance_km },
      dedupeKey: job.id,
    });
  }
}

/**
 * Queues an instant alert for every `instant` subscriber the published job matches, FAN_OUT_BATCH per transaction,
 * then for the top MATCH_ALERT_TOP workers it scores MATCH_ALERT_MIN_SCORE or more for, unless they turned alerts off.
 * A worker is alerted at most once per job (the job id is the outbox dedupe key, so a rerun queues nothing twice) and at
 * most INSTANT_ALERT_DAILY_CAP times per IST day. Each batch excludes the workers already alerted, so after a crash or a
 * `continue` the next call picks up where the last committed batch ended.
 */
export async function fanOutJobAlerts(db: Executor, jobId: string, now: Date, clock: () => number = Date.now): Promise<{ queued: number; result: TaskResult }> {
  const started = clock();
  let queued = 0;
  for (;;) {
    const batch = await db.transaction().execute(async trx => {
      await repo.lockFanOut(trx);
      const job = await repo.findPublishedJob(trx, jobId);
      if (!job) return { job, rows: [] };
      const rows = await repo.lockInstantRecipients(trx, jobId, INSTANT_ALERT_RADIUS_KM, { now, dailyCap: INSTANT_ALERT_DAILY_CAP, limit: FAN_OUT_BATCH });
      await enqueueAlerts(trx, job, rows);
      return { job, rows };
    });
    queued += batch.rows.length;
    if (!batch.job) return { queued, result: 'done' };
    if (batch.rows.length < FAN_OUT_BATCH) break;
    if (clock() - started > FAN_OUT_SLICE_MS) return { queued, result: 'continue' };
  }
  queued += await db.transaction().execute(async trx => {
    await repo.lockFanOut(trx);
    const job = await repo.findPublishedJob(trx, jobId);
    if (!job) return 0;
    const rows = await repo.matchedRecipients(trx, jobId, MATCH_ALERT_MIN_SCORE, MATCH_ALERT_SCAN, { now, dailyCap: INSTANT_ALERT_DAILY_CAP, limit: MATCH_ALERT_TOP });
    await enqueueAlerts(trx, job, rows);
    return rows.length;
  });
  return { queued, result: 'done' };
}

/** The worker side of onJobPublished. One slice is at most FAN_OUT_SLICE_MS plus one batch, well under a minute. */
export const jobPublishedTask = defineTask({
  kind: 'job_published',
  maxRunMs: 60_000,
  async run({ db, payload, now }) {
    return (await fanOutJobAlerts(db, payload.jobId, now)).result;
  },
});
