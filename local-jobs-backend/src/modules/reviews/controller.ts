import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import type { Pagination } from '../../platform/http/pagination';
import { created, ok, paginated } from '../../platform/http/respond';
import type { CreateReviewInput } from './schemas';
import * as service from './service';

export async function create(req: Request<object, unknown, CreateReviewInput>, res: Response): Promise<void> {
  created(res, await service.createReview(currentUser(req), req.body));
}

export async function forWorker(req: Request<{ workerId: string }, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await service.workerReviews(req.params.workerId, req.query);
  paginated(res, rows, { ...req.query, total });
}

export async function forEmployer(req: Request<{ employerId: string }, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await service.employerReviews(req.params.employerId, req.query);
  paginated(res, rows, { ...req.query, total });
}

export async function pending(req: Request, res: Response): Promise<void> {
  ok(res, await service.pendingReviews(currentUser(req)));
}
