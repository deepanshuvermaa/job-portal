import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { unlockBody, unlockParams } from './schemas';

export const unlockRoutes = Router();
const employer = [authenticate, requireRole('employer')];

unlockRoutes.get('/api/unlocks', employer, wrap(controller.list));
unlockRoutes.post('/api/unlocks', employer, validate({ body: unlockBody }), wrap(controller.unlock));
unlockRoutes.get('/api/unlocks/:worker_id', employer, validate({ params: unlockParams }), wrap(controller.contact));
