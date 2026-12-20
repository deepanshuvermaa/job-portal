import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { interviewParams, interviewStatusBody, respondBody, scheduleInterviewBody } from './schemas';

export const interviewRoutes = Router();
const employer = [authenticate, requireRole('employer')];

interviewRoutes.post('/api/interviews/schedule', employer, validate({ body: scheduleInterviewBody }), wrap(controller.schedule));
interviewRoutes.get('/api/interviews/my', authenticate, wrap(controller.mine));
interviewRoutes.put(
  '/api/interviews/:id/status',
  employer,
  validate({ params: interviewParams, body: interviewStatusBody }),
  wrap(controller.updateStatus),
);
interviewRoutes.post('/api/interviews/:id/no-show', employer, validate({ params: interviewParams }), wrap(controller.noShow));
interviewRoutes.post(
  '/api/interviews/:id/respond',
  authenticate,
  requireRole('worker'),
  validate({ params: interviewParams, body: respondBody }),
  wrap(controller.respond),
);
interviewRoutes.get('/api/interviews/:id', authenticate, validate({ params: interviewParams }), wrap(controller.detail));
