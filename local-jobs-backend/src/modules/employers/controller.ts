import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import { ok } from '../../platform/http/respond';
import { employerDocumentBody, type EmployerProfileInput } from './schemas';
import * as service from './service';

export async function getProfile(req: Request, res: Response): Promise<void> {
  ok(res, await service.getOwnProfile(currentUser(req).userId));
}

export async function updateProfile(req: Request<object, unknown, EmployerProfileInput>, res: Response): Promise<void> {
  const completion = await service.updateOwnProfile(currentUser(req).userId, req.body);
  ok(res, { message: 'Profile updated', completion });
}

export async function uploadDocument(req: Request, res: Response): Promise<void> {
  const { documentType } = employerDocumentBody.parse(req.body);
  if (!req.file) throw AppError.validation('Please choose a file to upload');
  ok(res, await service.uploadDocument(currentUser(req).userId, documentType, req.file.buffer));
}
