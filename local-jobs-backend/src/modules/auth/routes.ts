import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { passwordLoginBody, refreshBody, registerEmployerBody, registerWorkerBody, setPasswordBody, verifyBody } from './schemas';

export const authRoutes = Router();

authRoutes.post('/api/firebase-auth/verify', validate({ body: verifyBody }), wrap(controller.verify));
authRoutes.post('/api/firebase-auth/register/worker', validate({ body: registerWorkerBody }), wrap(controller.registerWorker));
authRoutes.post(
  '/api/firebase-auth/register/employer',
  validate({ body: registerEmployerBody }),
  wrap(controller.registerEmployer),
);
authRoutes.post('/api/firebase-auth/refresh-token', validate({ body: refreshBody }), wrap(controller.refresh));
authRoutes.post('/api/auth/password/login', validate({ body: passwordLoginBody }), wrap(controller.passwordLogin));
authRoutes.put('/api/auth/password', authenticate, validate({ body: setPasswordBody }), wrap(controller.setPassword));
authRoutes.get('/api/auth/me', authenticate, wrap(controller.me));
authRoutes.post('/api/auth/logout', authenticate, wrap(controller.logout));
