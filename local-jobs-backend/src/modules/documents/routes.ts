import { Router } from 'express';
import { authenticate } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { signedUrlQuery } from './schemas';

export const documentRoutes = Router();

documentRoutes.get('/api/documents/signed-url', authenticate, validate({ query: signedUrlQuery }), wrap(controller.signedUrl));
