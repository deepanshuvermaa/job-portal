import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import type { Pagination } from '../../platform/http/pagination';
import { created, ok, paginated } from '../../platform/http/respond';
import type { JobParams } from '../jobs/schemas';
import type { ApplicationParams, ApplyInput, BulkUpdateInput, UpdateApplicationInput } from './schemas';
import * as service from './service';

export async function apply(req: Request<JobParams, unknown, ApplyInput>, res: Response): Promise<void> {
  created(res, await service.apply(currentUser(req).userId, req.params.jobId, req.body));
}

export async function mine(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await service.myApplications(currentUser(req).userId, req.query);
  paginated(res, rows, { ...req.query, total });
}

export async function withdraw(req: Request<ApplicationParams>, res: Response): Promise<void> {
  await service.withdraw(currentUser(req).userId, req.params.applicationId);
  ok(res, { message: 'Application withdrawn' });
}

export async function isApplied(req: Request<JobParams>, res: Response): Promise<void> {
  ok(res, await service.applicationState(currentUser(req).userId, req.params.jobId));
}

export async function forJob(req: Request<JobParams, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await service.applicantsForJob(currentUser(req).userId, req.params.jobId, req.query);
  paginated(res, rows, { ...req.query, total });
}

export async function update(req: Request<ApplicationParams, unknown, UpdateApplicationInput>, res: Response): Promise<void> {
  await service.updateApplication(currentUser(req), req.params.applicationId, req.body);
  ok(res, { message: 'Application updated' });
}

export async function bulkUpdate(req: Request<object, unknown, BulkUpdateInput>, res: Response): Promise<void> {
  ok(res, await service.bulkUpdate(currentUser(req).userId, req.body));
}

export async function confirmHire(req: Request<ApplicationParams>, res: Response): Promise<void> {
  ok(res, await service.confirmHire(currentUser(req), req.params.applicationId));
}
