import { db } from '../../platform/db/db';
import { sql } from 'kysely';

const NOTIFICATION_LIMIT = 1000;

/** Fields that are internal (who approved) or always empty (full Aadhaar number) are not "the user's data". */
function withoutInternal<T extends object>(row: T | undefined): Omit<T, 'aadhaar_number' | 'verified_by'> | null {
  if (!row) return null;
  const { aadhaar_number: _a, verified_by: _v, ...rest } = row as T & { aadhaar_number?: unknown; verified_by?: unknown };
  return rest;
}

/** Unlocks where the user is either side: the employer who paid, or the worker who was contacted. */
const unlocksOf = (userId: string) =>
  db
    .selectFrom('contact_unlocks')
    .select(['employer_id', 'worker_id', 'application_id', 'credits_spent', 'created_at'])
    .where(eb => eb.or([eb('employer_id', '=', userId), eb('worker_id', '=', userId)]))
    .execute();

/**
 * Everything LocalJobs holds about this one person, so a DPDP access request is answered from the
 * product itself. Other people's data (applicants to your jobs, workers you viewed) is not included.
 */
export async function collectUserData(userId: string) {
  const [user, worker, employer, applications, jobs, notifications, reviews, reports, interviews, saved, alerts] = await Promise.all([
    db.selectFrom('users').select(['id', 'phone', 'email', 'role', 'language', 'is_verified', 'terms_version', 'terms_accepted_at', 'whatsapp_opt_in', 'whatsapp_opt_in_at', 'created_at']).where('id', '=', userId).executeTakeFirst(),
    db.selectFrom('worker_profiles').selectAll().where('user_id', '=', userId).executeTakeFirst(),
    db.selectFrom('employer_profiles').selectAll().where('user_id', '=', userId).executeTakeFirst(),
    db.selectFrom('applications').selectAll().where('worker_id', '=', userId).execute(),
    db.selectFrom('jobs').selectAll().where('employer_id', '=', userId).execute(),
    db.selectFrom('notifications').selectAll().where('user_id', '=', userId).orderBy('created_at', 'desc').limit(NOTIFICATION_LIMIT).execute(),
    db.selectFrom('reviews').selectAll().where(eb => eb.or([eb('reviewer_id', '=', userId), eb('reviewee_id', '=', userId)])).execute(),
    db.selectFrom('reports').selectAll().where('reporter_id', '=', userId).execute(),
    db.selectFrom('scheduled_interviews').selectAll().where(eb => eb.or([eb('worker_id', '=', userId), eb('employer_id', '=', userId)])).execute(),
    db.selectFrom('saved_jobs').selectAll().where('worker_id', '=', userId).execute(),
    db.selectFrom('job_alert_preferences').selectAll().where('worker_id', '=', userId).execute(),
  ]);
  const [payments, ledger, subscriptions, unlocks, invoices] = await Promise.all([
    db.selectFrom('credit_transactions').selectAll().where('employer_id', '=', userId).execute(),
    db.selectFrom('credit_ledger').selectAll().where('employer_id', '=', userId).execute(),
    db.selectFrom('subscriptions').selectAll().where('employer_id', '=', userId).execute(),
    unlocksOf(userId),
    db.selectFrom('invoices').selectAll().where('employer_id', '=', userId).execute(),
  ]);
  return {
    user,
    worker_profile: withoutInternal(worker),
    employer_profile: withoutInternal(employer),
    applications, jobs, notifications, reviews, reports_filed: reports, interviews, saved_jobs: saved, job_alerts: alerts,
    payments, credit_ledger: ledger, subscriptions, contact_unlocks: unlocks, invoices,
  };
}
