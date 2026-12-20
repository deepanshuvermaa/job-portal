import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import * as controller from './controller';

export const verificationRoutes = Router();

verificationRoutes.post('/api/verification/resubmit', authenticate, requireRole('worker', 'employer'), wrap(controller.resubmit));
