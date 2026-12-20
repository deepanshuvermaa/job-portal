import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { paginationQuery } from '../../platform/http/pagination';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import { jobParams } from '../jobs/schemas';
import * as controller from './controller';
import { inviteBody } from './schemas';

export const matchingRoutes = Router();
const employer = [authenticate, requireRole('employer')];
const worker = [authenticate, requireRole('worker')];

matchingRoutes.get('/api/employers/jobs/:jobId/suggested-workers', employer, validate({ params: jobParams, query: paginationQuery }), wrap(controller.suggested));
matchingRoutes.post('/api/employers/jobs/:jobId/invites', employer, validate({ params: jobParams, body: inviteBody }), wrap(controller.invite));
matchingRoutes.get('/api/workers/invites', worker, wrap(controller.myInvites));
