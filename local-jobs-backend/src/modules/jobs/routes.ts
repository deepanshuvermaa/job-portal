import { Router } from 'express';
import { authenticate, optionalAuth, requireRole } from '../../platform/auth/authenticate';
import { longPageQuery } from '../../platform/http/pagination';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { createJobBody, extendJobBody, jobParams, recommendedQuery, searchJobsQuery, updateJobBody } from './schemas';

export const jobRoutes = Router();
const employer = [authenticate, requireRole('employer')];
const worker = [authenticate, requireRole('worker')];
const withJob = validate({ params: jobParams });

jobRoutes.post('/api/employers/jobs', employer, validate({ body: createJobBody }), wrap(controller.create));
jobRoutes.get('/api/employers/jobs', employer, validate({ query: longPageQuery }), wrap(controller.listMine));
jobRoutes.get('/api/employers/jobs/:jobId', employer, withJob, wrap(controller.getMine));
jobRoutes.put(
  '/api/employers/jobs/:jobId',
  employer,
  validate({ params: jobParams, body: updateJobBody }),
  wrap(controller.update),
);
jobRoutes.put('/api/employers/jobs/:jobId/close', employer, withJob, wrap(controller.close));
jobRoutes.put('/api/employers/jobs/:jobId/reopen', employer, withJob, wrap(controller.reopen));
jobRoutes.put(
  '/api/employers/jobs/:jobId/extend',
  employer,
  validate({ params: jobParams, body: extendJobBody }),
  wrap(controller.extend),
);
jobRoutes.get('/api/employers/jobs/:jobId/analytics', employer, withJob, wrap(controller.analytics));

jobRoutes.get('/api/jobs/:jobId', optionalAuth, withJob, wrap(controller.detail));
jobRoutes.get('/api/workers/jobs/search', validate({ query: searchJobsQuery }), wrap(controller.search));
jobRoutes.get('/api/workers/jobs/recommended', worker, validate({ query: recommendedQuery }), wrap(controller.recommended));
jobRoutes.post('/api/workers/jobs/:jobId/save', worker, withJob, wrap(controller.save));
jobRoutes.delete('/api/workers/jobs/:jobId/save', worker, withJob, wrap(controller.unsave));
jobRoutes.get('/api/workers/saved-jobs', worker, validate({ query: longPageQuery }), wrap(controller.savedJobs));
jobRoutes.get('/api/workers/jobs/:jobId/is-saved', worker, withJob, wrap(controller.isSaved));
