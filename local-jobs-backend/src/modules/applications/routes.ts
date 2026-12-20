import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { paginationQuery } from '../../platform/http/pagination';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import { jobParams } from '../jobs/schemas';
import * as controller from './controller';
import { applicationParams, applyBody, bulkUpdateBody, updateApplicationBody } from './schemas';

export const applicationRoutes = Router();
const worker = [authenticate, requireRole('worker')];
const employer = [authenticate, requireRole('employer')];

applicationRoutes.post(
  '/api/workers/jobs/:jobId/apply',
  worker,
  validate({ params: jobParams, body: applyBody }),
  wrap(controller.apply),
);
applicationRoutes.get('/api/workers/applications', worker, validate({ query: paginationQuery }), wrap(controller.mine));
applicationRoutes.delete(
  '/api/workers/applications/:applicationId',
  worker,
  validate({ params: applicationParams }),
  wrap(controller.withdraw),
);
applicationRoutes.post(
  '/api/applications/:applicationId/confirm-hire',
  authenticate,
  requireRole('worker', 'employer'),
  validate({ params: applicationParams }),
  wrap(controller.confirmHire),
);
applicationRoutes.get('/api/workers/jobs/:jobId/is-applied', worker, validate({ params: jobParams }), wrap(controller.isApplied));

applicationRoutes.get(
  '/api/employers/jobs/:jobId/applications',
  employer,
  validate({ params: jobParams, query: paginationQuery }),
  wrap(controller.forJob),
);
// Must be registered before '/:applicationId', which would otherwise capture "bulk".
applicationRoutes.put('/api/employers/applications/bulk', employer, validate({ body: bulkUpdateBody }), wrap(controller.bulkUpdate));
applicationRoutes.put(
  '/api/employers/applications/:applicationId',
  authenticate,
  requireRole('employer', 'admin'),
  validate({ params: applicationParams, body: updateApplicationBody }),
  wrap(controller.update),
);
