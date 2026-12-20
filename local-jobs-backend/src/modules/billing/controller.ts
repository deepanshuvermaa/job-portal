import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import * as service from './service';
import type { UpdateBillingInput } from './schemas';

export async function status(_req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'public, max-age=30');
  ok(res, await service.publicStatus());
}

export async function adminGet(_req: Request, res: Response): Promise<void> {
  ok(res, await service.adminView());
}

export async function adminUpdate(req: Request<object, unknown, UpdateBillingInput>, res: Response): Promise<void> {
  ok(res, await service.update({ adminId: currentUser(req).userId, ip: req.ip, userAgent: req.get('user-agent') }, req.body));
}
