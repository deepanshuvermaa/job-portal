import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { SubscribeInput } from './schemas';
import * as service from './service';

export async function plans(_req: Request, res: Response): Promise<void> {
  ok(res, service.listPlans());
}

export async function mine(req: Request, res: Response): Promise<void> {
  ok(res, await service.mySubscription(currentUser(req).userId));
}

export async function subscribe(req: Request<object, unknown, SubscribeInput>, res: Response): Promise<void> {
  created(res, await service.subscribeFree(currentUser(req).userId, req.body.plan));
}
