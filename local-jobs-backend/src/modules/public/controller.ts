import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok, paginated } from '../../platform/http/respond';
import type { PublicJobsQuery, SalaryInsightsQuery } from './schemas';
import * as service from './service';

export async function stats(_req: Request, res: Response): Promise<void> {
  ok(res, await service.stats());
}

export async function faq(_req: Request, res: Response): Promise<void> {
  ok(res, service.faq());
}

export async function jobs(req: Request<object, unknown, unknown, PublicJobsQuery>, res: Response): Promise<void> {
  const { rows, page } = await service.openJobs(req.query);
  paginated(res, rows, page);
}

export async function job(req: Request<{ jobId: string }>, res: Response): Promise<void> {
  ok(res, await service.openJob(req.params.jobId));
}

export async function testimonials(_req: Request, res: Response): Promise<void> {
  ok(res, await service.testimonials());
}

export async function employerLogos(_req: Request, res: Response): Promise<void> {
  ok(res, await service.employerLogos());
}

export async function salaryInsights(req: Request<object, unknown, unknown, SalaryInsightsQuery>, res: Response): Promise<void> {
  ok(res, await service.salaryInsights(req.query));
}

export async function employer(req: Request<{ employerId: string }>, res: Response): Promise<void> {
  ok(res, await service.employerProfile(req.params.employerId));
}

export async function worker(req: Request<{ workerId: string }>, res: Response): Promise<void> {
  ok(res, await service.workerProfile(currentUser(req), req.params.workerId));
}
