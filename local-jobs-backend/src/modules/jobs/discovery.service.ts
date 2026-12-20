/**
 * Worker- and public-facing job reads: detail, search, recommendations and saved jobs.
 */
import type { AuthUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import { countJobView } from '../../platform/job-views';
import * as applicationsRepo from '../applications/repository';
import * as workersRepo from '../workers/repository';
import { resolveGeo } from './geo';
import * as repo from './repository';
import type { RecommendedQuery } from './schemas';
import * as savedRepo from './saved.repository';
import type { SearchJobsQuery } from './schemas';
import type { Pagination } from '../../platform/http/pagination';

interface WithEmployerColumns {
  employer_id: string | null;
  employer_business_name: string | null;
  employer_average_rating: number | null;
}

/** Every worker-facing job list carries the same `employer` object, so one card component renders them all. */
export function withEmployer<T extends WithEmployerColumns>(row: T) {
  const { employer_business_name, employer_average_rating, ...job } = row;
  const employer =
    employer_business_name === null
      ? null
      : { user_id: row.employer_id, business_name: employer_business_name, average_rating: employer_average_rating };
  return { ...job, employer };
}

/**
 * Open jobs are public. Drafts and closed jobs are visible only to their owner and admins, and, once the job
 * has closed, to a worker who saved it or applied to it, so their saved list and applications do not lead to a dead end.
 */
export async function jobDetail(jobId: string, viewer: AuthUser | undefined, client: { ip?: string; userAgent?: string }) {
  const row = await repo.findPublic(jobId);
  const privileged = Boolean(viewer && (viewer.role === 'admin' || viewer.userId === row?.employer_id));
  if (!row || (!privileged && !(await repo.employerStanding(row.employer_id)))) throw AppError.notFound('Job not found');
  if (row.status !== 'open' && !privileged && !(await workerKnowsJob(viewer, row))) throw AppError.notFound('Job not found');
  if (!privileged && row.status === 'open') {
    countJobView({ jobId, workerId: viewer?.role === 'worker' ? viewer.userId : undefined, ...client });
  }
  const invitedAt = viewer?.role === 'worker' ? await repo.inviteTime(viewer.userId, jobId) : undefined;
  return invitedAt === undefined ? withEmployer(row) : { ...withEmployer(row), invited_at: invitedAt };
}

async function workerKnowsJob(viewer: AuthUser | undefined, job: { id: string; status: string | null }): Promise<boolean> {
  if (viewer?.role !== 'worker' || job.status === 'draft') return false;
  return (await savedRepo.isSaved(viewer.userId, job.id)) || (await applicationsRepo.statusFor(viewer.userId, job.id)) !== null;
}

export async function searchJobs(query: SearchJobsQuery) {
  const { page, limit, lat, lng, radius_km, ...filters } = query;
  const geo = await resolveGeo({ lat, lng, radius_km, city: filters.city });
  const { rows, total } = await repo.searchOpen({ ...filters, geo }, { page, limit });
  return { rows: rows.map(withEmployer), page: { page, limit, total } };
}

/** Ranked by recommend_jobs() in SQL, which scores through match_score(): 70+ is a good match, 50-69 a close one, and nothing below 50 is shown. */
/** With any feed filter set, "best for you" ranks within those filters; with none, across the worker's area (QW-04). */
export async function recommendedJobs(workerId: string, query: RecommendedQuery) {
  if (!(await workersRepo.hasProfile(workerId))) throw AppError.notFound('Please complete your profile first');
  const { page: pageNo, limit, lat, lng, radius_km, ...rest } = query;
  const page = { page: pageNo, limit };
  const filtered = lat !== undefined || radius_km !== undefined || Object.values(rest).some(value => value !== undefined);
  const filters = filtered ? { ...rest, geo: await resolveGeo({ lat, lng, radius_km, city: rest.city }) } : undefined;
  const { rows, total } = await repo.recommendedFor(workerId, page, filters);
  return { rows: rows.map(({ total_matches: _total, ...job }) => withEmployer(job)), page: { ...page, total } };
}

export async function saveJob(workerId: string, jobId: string): Promise<void> {
  const job = await repo.findForOwnership(jobId);
  if (!job) throw AppError.notFound('Job not found');
  if (job.status !== 'open') throw new AppError('JOB_NOT_OPEN', 409, 'This job is no longer open, so it cannot be saved');
  await savedRepo.save(workerId, jobId);
}

export const unsaveJob = (workerId: string, jobId: string) => savedRepo.unsave(workerId, jobId);

export async function savedJobs(workerId: string, page: Pagination) {
  const { rows, total } = await savedRepo.listForWorker(workerId, page);
  return { rows: rows.map(({ saved_id, saved_at, ...job }) => ({ id: saved_id, job_id: job.id, created_at: saved_at, job })), total };
}

export const isJobSaved = (workerId: string, jobId: string) => savedRepo.isSaved(workerId, jobId);
