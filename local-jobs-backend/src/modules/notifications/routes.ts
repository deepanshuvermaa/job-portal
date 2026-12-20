import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { notificationParams, preferencesBody, pushTokenBody, pushTokenRemoveBody } from './schemas';

export const notificationRoutes = Router();

notificationRoutes.get('/api/notifications', authenticate, wrap(controller.list));
notificationRoutes.put('/api/notifications/read-all', authenticate, wrap(controller.markAllRead));
notificationRoutes.put(
  '/api/notifications/:notificationId/read',
  authenticate,
  validate({ params: notificationParams }),
  wrap(controller.markRead),
);

notificationRoutes.get('/api/notifications/preferences', authenticate, wrap(controller.getPreferences));
notificationRoutes.put('/api/notifications/preferences', authenticate, validate({ body: preferencesBody }), wrap(controller.savePreferences));
notificationRoutes.post('/api/notifications/push-tokens', authenticate, validate({ body: pushTokenBody }), wrap(controller.registerPushToken));
notificationRoutes.delete('/api/notifications/push-tokens', authenticate, validate({ body: pushTokenRemoveBody }), wrap(controller.removePushToken));
