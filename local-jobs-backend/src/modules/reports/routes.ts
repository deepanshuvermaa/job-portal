import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { longPageQuery } from '../../platform/http/pagination';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { createReportBody } from './schemas';

export const reportRoutes = Router();

reportRoutes.post('/api/reports', authenticate, validate({ body: createReportBody }), wrap(controller.create));
reportRoutes.get('/api/reports/my', authenticate, validate({ query: longPageQuery }), wrap(controller.mine));
