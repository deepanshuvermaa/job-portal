import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { consentBody, languageBody } from './schemas';

export const accountRoutes = Router();

accountRoutes.get('/api/account/consent', authenticate, wrap(controller.consentStatus));
accountRoutes.post('/api/account/consent', authenticate, validate({ body: consentBody }), wrap(controller.acceptConsent));
accountRoutes.put('/api/account/language', authenticate, validate({ body: languageBody }), wrap(controller.updateLanguage));
accountRoutes.post('/api/account/export', authenticate, wrap(controller.exportData));
accountRoutes.post('/api/account/delete-request', authenticate, wrap(controller.requestDeletion));
