import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { subscribeBody } from './schemas';

export const subscriptionRoutes = Router();
const employer = [authenticate, requireRole('employer')];

subscriptionRoutes.get('/api/subscriptions/plans', wrap(controller.plans));
subscriptionRoutes.get('/api/subscriptions/my', employer, wrap(controller.mine));
subscriptionRoutes.post('/api/subscriptions/subscribe', employer, validate({ body: subscribeBody }), wrap(controller.subscribe));
