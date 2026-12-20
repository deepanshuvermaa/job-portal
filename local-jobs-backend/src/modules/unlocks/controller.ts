import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { UnlockInput, UnlockParams } from './schemas';
import * as service from './service';

export async function unlock(req: Request<object, unknown, UnlockInput>, res: Response): Promise<void> {
  const result = await service.unlock(currentUser(req).userId, req.body);
  if (result.already) ok(res, result);
  else created(res, result, 'Contact unlocked');
}

export async function contact(req: Request<UnlockParams>, res: Response): Promise<void> {
  ok(res, await service.contact(currentUser(req).userId, req.params.worker_id));
}

export async function list(req: Request, res: Response): Promise<void> {
  ok(res, await service.unlockedWorkers(currentUser(req).userId));
}
