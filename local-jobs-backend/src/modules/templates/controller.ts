import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { created, ok } from '../../platform/http/respond';
import type { CreateTemplateInput, TemplateParams } from './schemas';
import * as service from './service';

export async function create(req: Request<object, unknown, CreateTemplateInput>, res: Response): Promise<void> {
  created(res, await service.createTemplate(currentUser(req).userId, req.body));
}

export async function list(req: Request, res: Response): Promise<void> {
  ok(res, await service.listTemplates(currentUser(req).userId));
}

export async function remove(req: Request<TemplateParams>, res: Response): Promise<void> {
  await service.deleteTemplate(currentUser(req).userId, req.params.templateId);
  ok(res, { message: 'Template deleted' });
}

export async function createJob(req: Request<TemplateParams>, res: Response): Promise<void> {
  created(res, await service.createJobFromTemplate(currentUser(req).userId, req.params.templateId));
}
