import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { createTemplateBody, templateParams } from './schemas';

export const templateRoutes = Router();
const employer = [authenticate, requireRole('employer')];
const withTemplate = validate({ params: templateParams });

templateRoutes.post('/api/employers/templates', employer, validate({ body: createTemplateBody }), wrap(controller.create));
templateRoutes.get('/api/employers/templates', employer, wrap(controller.list));
templateRoutes.delete('/api/employers/templates/:templateId', employer, withTemplate, wrap(controller.remove));
templateRoutes.post('/api/employers/templates/:templateId/create-job', employer, withTemplate, wrap(controller.createJob));
