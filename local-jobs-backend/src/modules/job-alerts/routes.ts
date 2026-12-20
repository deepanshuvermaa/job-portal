import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { alertPreferencesBody } from './schemas';

export const jobAlertRoutes = Router();
const worker = [authenticate, requireRole('worker')];

jobAlertRoutes.get('/api/job-alerts/preferences', worker, wrap(controller.get));
jobAlertRoutes.put('/api/job-alerts/preferences', worker, validate({ body: alertPreferencesBody }), wrap(controller.save));
jobAlertRoutes.post('/api/job-alerts/check', worker, wrap(controller.check));
