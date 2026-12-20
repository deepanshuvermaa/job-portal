import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import type { Pagination } from '../../platform/http/pagination';
import { ok, paginated } from '../../platform/http/respond';
import type { JobParams } from '../jobs/schemas';
import type { InviteInput } from './schemas';
import * as service from './service';

export async function suggested(req: Request<JobParams, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, page } = await service.suggestedWorkers(currentUser(req).userId, req.params.jobId, req.query);
  paginated(res, rows, page);
}

export async function invite(req: Request<JobParams, unknown, InviteInput>, res: Response): Promise<void> {
  ok(res, await service.invite(currentUser(req).userId, req.params.jobId, req.body.worker_id));
}

export async function myInvites(req: Request, res: Response): Promise<void> {
  ok(res, await service.myInvites(currentUser(req).userId));
}
