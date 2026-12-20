import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { employerParams, jobParams, publicJobsQuery, salaryInsightsQuery, workerParams } from './schemas';

export const publicRoutes = Router();

publicRoutes.get('/api/public/stats', wrap(controller.stats));
publicRoutes.get('/api/public/faq', wrap(controller.faq));
publicRoutes.get('/api/public/jobs', validate({ query: publicJobsQuery }), wrap(controller.jobs));
publicRoutes.get('/api/public/jobs/:jobId', validate({ params: jobParams }), wrap(controller.job));
publicRoutes.get('/api/public/testimonials', wrap(controller.testimonials));
publicRoutes.get('/api/public/employer-logos', wrap(controller.employerLogos));
publicRoutes.get('/api/public/salary-insights', validate({ query: salaryInsightsQuery }), wrap(controller.salaryInsights));
publicRoutes.get('/api/public/employers/:employerId', validate({ params: employerParams }), wrap(controller.employer));
publicRoutes.get(
  '/api/public/workers/:workerId',
  authenticate,
  requireRole('employer'),
  validate({ params: workerParams }),
  wrap(controller.worker),
);
