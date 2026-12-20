import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { longPageQuery } from '../../platform/http/pagination';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { createReviewBody, employerParams, workerParams } from './schemas';

export const reviewRoutes = Router();

reviewRoutes.post('/api/reviews', authenticate, validate({ body: createReviewBody }), wrap(controller.create));
reviewRoutes.get('/api/reviews/pending', authenticate, wrap(controller.pending));
// Signed-in readers only (#11): the lists name real people, so they are not open to scrapers.
reviewRoutes.get('/api/workers/:workerId/reviews', authenticate, validate({ params: workerParams, query: longPageQuery }), wrap(controller.forWorker));
reviewRoutes.get('/api/employers/:employerId/reviews', authenticate, validate({ params: employerParams, query: longPageQuery }), wrap(controller.forEmployer));
