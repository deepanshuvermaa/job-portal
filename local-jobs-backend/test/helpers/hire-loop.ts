/**
 * Builders shared by the W2-C suites (geo, matching, hire loop, interviews, reminders).
 */
import { db } from '../../src/platform/db/db';
import { IDS } from './fixtures';

/** An active paid plan, so an employer may hold many open jobs. */
export async function givePlan(employerId: string, maxActiveJobs = 50): Promise<void> {
  await db
    .insertInto('subscriptions')
    .values({ employer_id: employerId, plan: 'growth', credits_per_month: 50, max_active_jobs: maxActiveJobs, price: 1499, status: 'active' })
    .execute();
}

export async function insertJob(id: string, city: string, extra: Record<string, unknown> = {}): Promise<void> {
  await db
    .insertInto('jobs')
    .values({
      id,
      employer_id: IDS.E1,
      title: `Job ${id}`,
      description: 'Work',
      job_type: 'driver',
      employment_type: 'full-time',
      location: city,
      city,
      status: 'open',
      ...extra,
    })
    .execute();
}

export const coordsOf = (table: 'jobs' | 'worker_profiles', key: string) =>
  table === 'jobs'
    ? db.selectFrom('jobs').select(['latitude', 'longitude']).where('id', '=', key).executeTakeFirstOrThrow()
    : db.selectFrom('worker_profiles').select(['latitude', 'longitude']).where('user_id', '=', key).executeTakeFirstOrThrow();

export const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);

/**
 * An interview for the seeded employer and worker, charged one credit like the real flow. It has no application, so any
 * number can exist next to the seeded I1 (one scheduled interview per application is a database rule, QE-04).
 */
export async function insertInterview(id: string, scheduledAt: Date, spend = true): Promise<void> {
  await db
    .insertInto('scheduled_interviews')
    .values({
      id,
      application_id: null,
      worker_id: IDS.W1,
      employer_id: IDS.E1,
      job_id: IDS.J1,
      interview_type: 'call',
      scheduled_at: scheduledAt,
      status: 'scheduled',
    })
    .execute();
  if (spend) {
    await db.updateTable('credits').set(eb => ({ credits_remaining: eb('credits_remaining', '-', 1), credits_used: eb('credits_used', '+', 1) })).where('employer_id', '=', IDS.E1).execute();
    await db
      .insertInto('credit_ledger')
      .values({ employer_id: IDS.E1, delta: -1, balance_after: 4, reason: 'interview_spend', ref_id: id })
      .execute();
  }
}
