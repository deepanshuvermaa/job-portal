import { inTransaction } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import { enqueueNotification } from '../../platform/notify/enqueue';
import * as jobsRepo from '../jobs/repository';
import * as repo from './repository';
import type { AlertPreferencesInput } from './schemas';

const LOOKBACK_DAYS = 7;
const MAX_MATCHES = 20;

export async function preferences(workerId: string) {
  return (
    (await repo.find(workerId)) ?? {
      worker_id: workerId,
      categories: [],
      cities: [],
      min_salary: null,
      employment_types: [],
      is_active: true,
      frequency: 'daily',
    }
  );
}

export async function savePreferences(workerId: string, input: AlertPreferencesInput) {
  const existed = Boolean(await repo.find(workerId));
  return { preferences: await repo.upsert(workerId, input), created: !existed };
}

export async function checkNow(workerId: string) {
  const prefs = await repo.find(workerId);
  if (!prefs || prefs.is_active === false) throw AppError.validation('Please set up your job alerts first');
  const matching = await jobsRepo.findRecentMatching(
    {
      categories: prefs.categories ?? [],
      cities: prefs.cities ?? [],
      employmentTypes: prefs.employment_types ?? [],
      minSalary: prefs.min_salary,
      since: new Date(Date.now() - LOOKBACK_DAYS * 86_400_000),
    },
    MAX_MATCHES,
  );
  // Same dedupe key as the instant alert, so a job the worker was already told about is not announced twice.
  await inTransaction(async trx => {
    for (const job of matching) {
      await enqueueNotification(trx, {
        userId: workerId,
        template: 'job_alert_instant',
        params: { jobId: job.id, jobTitle: job.title, city: job.city, distanceKm: null },
        dedupeKey: job.id,
      });
    }
  });
  return { matching_jobs: matching, notifications_created: matching.length };
}
