import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { AlertPreferencesInput } from './schemas';
import * as service from './service';

export async function get(req: Request, res: Response): Promise<void> {
  ok(res, await service.preferences(currentUser(req).userId));
}

export async function save(req: Request<object, unknown, AlertPreferencesInput>, res: Response): Promise<void> {
  const result = await service.savePreferences(currentUser(req).userId, req.body);
  if (result.created) created(res, result.preferences);
  else ok(res, result.preferences);
}

export async function check(req: Request, res: Response): Promise<void> {
  ok(res, await service.checkNow(currentUser(req).userId));
}
