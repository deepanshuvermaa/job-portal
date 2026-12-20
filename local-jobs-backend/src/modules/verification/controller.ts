import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import * as service from './service';

export async function resubmit(req: Request, res: Response): Promise<void> {
  const { userId, role } = currentUser(req);
  ok(res, await service.resubmit(userId, role === 'worker' ? 'worker' : 'employer'));
}
