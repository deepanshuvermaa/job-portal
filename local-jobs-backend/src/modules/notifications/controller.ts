import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { NotificationParams, PreferencesBody, PushTokenBody, PushTokenRemoveBody } from './schemas';
import * as service from './service';

export async function list(req: Request, res: Response): Promise<void> {
  ok(res, await service.listMine(currentUser(req).userId));
}

export async function markRead(req: Request<NotificationParams>, res: Response): Promise<void> {
  await service.markRead(req.params.notificationId, currentUser(req).userId);
  ok(res, { success: true });
}

export async function markAllRead(req: Request, res: Response): Promise<void> {
  await service.markAllRead(currentUser(req).userId);
  ok(res, { success: true });
}

export async function getPreferences(req: Request, res: Response): Promise<void> {
  ok(res, await service.getPreferences(currentUser(req).userId));
}

export async function savePreferences(req: Request<unknown, unknown, PreferencesBody>, res: Response): Promise<void> {
  ok(res, await service.savePreferences(currentUser(req).userId, req.body));
}

export async function registerPushToken(req: Request<unknown, unknown, PushTokenBody>, res: Response): Promise<void> {
  await service.registerPushToken(currentUser(req).userId, req.body.token, req.body.platform);
  created(res, { success: true });
}

export async function removePushToken(req: Request<unknown, unknown, PushTokenRemoveBody>, res: Response): Promise<void> {
  await service.removePushToken(currentUser(req).userId, req.body.token);
  ok(res, { success: true });
}
