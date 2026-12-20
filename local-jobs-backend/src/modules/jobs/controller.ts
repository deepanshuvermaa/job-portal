import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import type { Pagination } from '../../platform/http/pagination';
import { created, ok, paginated } from '../../platform/http/respond';
import * as discovery from './discovery.service';
import type { CreateJobInput, ExtendJobInput, JobParams, RecommendedQuery, SearchJobsQuery, UpdateJobInput } from './schemas';
import * as service from './service';

export async function create(req: Request<object, unknown, CreateJobInput>, res: Response): Promise<void> {
  created(res, await service.createJob(currentUser(req).userId, req.body));
}

/** `counts` holds every job's status, not just this page's, so the dashboard totals stay right (#11). */
export async function listMine(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total, counts } = await service.listMyJobs(currentUser(req).userId, req.query);
  paginated(res, rows, { ...req.query, total }, { counts });
}

/** One of the employer's own jobs with its owner-only fields, for the edit form. */
export async function getMine(req: Request<JobParams>, res: Response): Promise<void> {
  ok(res, await service.getMyJob(currentUser(req).userId, req.params.jobId));
}

export async function update(req: Request<JobParams, unknown, UpdateJobInput>, res: Response): Promise<void> {
  const { status, moderation_reasons } = await service.updateJob(currentUser(req).userId, req.params.jobId, req.body);
  ok(res, { message: 'Job updated', status, moderation_reasons });
}

export async function close(req: Request<JobParams>, res: Response): Promise<void> {
  await service.closeJob(currentUser(req).userId, req.params.jobId);
  ok(res, { message: 'Job closed' });
}

export async function reopen(req: Request<JobParams>, res: Response): Promise<void> {
  await service.reopenJob(currentUser(req).userId, req.params.jobId);
  ok(res, { message: 'Job reopened' });
}

export async function extend(req: Request<JobParams, unknown, ExtendJobInput>, res: Response): Promise<void> {
  await service.extendJob(currentUser(req).userId, req.params.jobId, req.body.days);
  ok(res, { message: `Job extended by ${req.body.days} days` });
}

export async function analytics(req: Request<JobParams>, res: Response): Promise<void> {
  ok(res, await service.jobAnalytics(currentUser(req).userId, req.params.jobId));
}

export async function detail(req: Request<JobParams>, res: Response): Promise<void> {
  const client = { ip: req.ip, userAgent: req.get('user-agent') };
  ok(res, await discovery.jobDetail(req.params.jobId, req.user, client));
}

export async function search(req: Request<object, unknown, unknown, SearchJobsQuery>, res: Response): Promise<void> {
  const { rows, page } = await discovery.searchJobs(req.query);
  paginated(res, rows, page);
}

export async function recommended(req: Request<object, unknown, unknown, RecommendedQuery>, res: Response): Promise<void> {
  const { rows, page } = await discovery.recommendedJobs(currentUser(req).userId, req.query);
  paginated(res, rows, page);
}

export async function save(req: Request<JobParams>, res: Response): Promise<void> {
  await discovery.saveJob(currentUser(req).userId, req.params.jobId);
  created(res, { message: 'Job saved' });
}

export async function unsave(req: Request<JobParams>, res: Response): Promise<void> {
  await discovery.unsaveJob(currentUser(req).userId, req.params.jobId);
  ok(res, { message: 'Job unsaved' });
}

export async function savedJobs(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await discovery.savedJobs(currentUser(req).userId, req.query);
  paginated(res, rows, { ...req.query, total });
}

export async function isSaved(req: Request<JobParams>, res: Response): Promise<void> {
  ok(res, { isSaved: await discovery.isJobSaved(currentUser(req).userId, req.params.jobId) });
}
