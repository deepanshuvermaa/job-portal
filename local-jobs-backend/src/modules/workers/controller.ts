import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { AppError } from '../../platform/http/app-error';
import { ok, paginated } from '../../platform/http/respond';
import { workerDocumentBody, type BrowseWorkersQuery, type WorkerProfileInput } from './schemas';
import * as service from './service';

export async function getProfile(req: Request, res: Response): Promise<void> {
  ok(res, await service.getOwnProfile(currentUser(req).userId));
}

export async function updateProfile(req: Request<object, unknown, WorkerProfileInput>, res: Response): Promise<void> {
  const completion = await service.updateOwnProfile(currentUser(req).userId, req.body);
  ok(res, { message: 'Profile updated', completion });
}

export async function uploadVoiceIntro(req: Request, res: Response): Promise<void> {
  if (!req.file) throw AppError.validation('Please record your voice again');
  ok(res, { url: await service.setVoiceIntro(currentUser(req).userId, req.file.buffer) });
}

export async function removeVoiceIntro(req: Request, res: Response): Promise<void> {
  ok(res, { url: await service.setVoiceIntro(currentUser(req).userId, null) });
}

export async function uploadDocument(req: Request, res: Response): Promise<void> {
  // Multipart fields are parsed by multer, so validate them here rather than in validate().
  const { documentType } = workerDocumentBody.parse(req.body);
  if (!req.file) throw AppError.validation('Please choose a file to upload');
  ok(res, await service.uploadDocument(currentUser(req).userId, documentType, req.file.buffer));
}

export async function browse(req: Request<object, unknown, unknown, BrowseWorkersQuery>, res: Response): Promise<void> {
  const { rows, page } = await service.browseApprovedWorkers(req.query);
  paginated(res, rows, page);
}
