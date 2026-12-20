import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import type { Pagination } from '../../platform/http/pagination';
import { created, ok, paginated } from '../../platform/http/respond';
import type { CreateReportInput } from './schemas';
import * as service from './service';

export async function create(req: Request<object, unknown, CreateReportInput>, res: Response): Promise<void> {
  const { report, already_reported } = await service.createReport(currentUser(req).userId, req.body);
  (already_reported ? ok : created)(res, { ...report, already_reported });
}

export async function mine(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { rows, total } = await service.myReports(currentUser(req).userId, req.query);
  paginated(res, rows, { ...req.query, total });
}
