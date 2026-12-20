import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok } from '../../platform/http/respond';
import type { ConsentInput, LanguageInput } from './schemas';
import * as service from './service';

export async function consentStatus(req: Request, res: Response): Promise<void> {
  ok(res, await service.consentStatus(currentUser(req).userId));
}

export async function acceptConsent(req: Request<object, unknown, ConsentInput>, res: Response): Promise<void> {
  ok(res, await service.acceptConsent(currentUser(req).userId, req.body));
}

export async function updateLanguage(req: Request<object, unknown, LanguageInput>, res: Response): Promise<void> {
  ok(res, await service.setLanguage(currentUser(req).userId, req.body));
}

export async function exportData(req: Request, res: Response): Promise<void> {
  const { userId } = currentUser(req);
  res.setHeader('Content-Disposition', 'attachment; filename="localjobs-my-data.json"');
  ok(res, await service.exportData(userId));
}

export async function requestDeletion(req: Request, res: Response): Promise<void> {
  const { userId, role } = currentUser(req);
  ok(res, await service.requestDeletion(userId, role));
}
