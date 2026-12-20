import type { AuthUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import type { Pagination } from '../../platform/http/pagination';
import * as applicationsRepo from '../applications/repository';
import * as jobsRepo from '../jobs/repository';
import * as repo from './repository';
import type { CreateReviewInput } from './schemas';

const PENDING_LIMIT = 5;

const noRelationship = () => AppError.forbidden('You can only review someone you worked with through a hire');

/** A review needs a hired application linking reviewer and reviewee on that job. */
export async function createReview(reviewer: AuthUser, input: CreateReviewInput) {
  const job = await jobsRepo.findForOwnership(input.job_id);
  if (!job?.employer_id) throw AppError.notFound('Job not found');

  const asEmployer = reviewer.role === 'employer' && job.employer_id === reviewer.userId;
  const asWorker = reviewer.role === 'worker' && input.reviewee_id === job.employer_id;
  if (!asEmployer && !asWorker) throw noRelationship();

  const workerId = asEmployer ? input.reviewee_id : reviewer.userId;
  const hired = await applicationsRepo.findHired(input.job_id, workerId);
  if (!hired) throw noRelationship();

  return repo.insert({
    reviewerId: reviewer.userId,
    revieweeId: input.reviewee_id,
    jobId: input.job_id,
    applicationId: hired.id,
    rating: input.rating,
    comment: input.comment ?? null,
    type: asEmployer ? 'employer_to_worker' : 'worker_to_employer',
  });
}

export async function workerReviews(workerId: string, page: Pagination) {
  const { rows, total } = await repo.listForWorker(workerId, page);
  return { rows: rows.map(({ reviewer_name, ...review }) => ({ ...review, reviewer_profile: { business_name: reviewer_name } })), total };
}

export async function employerReviews(employerId: string, page: Pagination) {
  const { rows, total } = await repo.listForEmployer(employerId, page);
  return { rows: rows.map(({ reviewer_name, ...review }) => ({ ...review, reviewer_profile: { full_name: reviewer_name } })), total };
}

/** Admins have no hires to review. */
export async function pendingReviews(user: AuthUser) {
  if (user.role === 'admin') return [];
  return repo.listPending(user.userId, user.role === 'worker' ? 'worker' : 'employer', PENDING_LIMIT);
}
