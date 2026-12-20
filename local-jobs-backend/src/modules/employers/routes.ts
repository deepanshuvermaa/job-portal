import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { upload } from '../../platform/http/upload';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { updateEmployerProfileBody } from './schemas';

export const employerRoutes = Router();
const employer = [authenticate, requireRole('employer')];

employerRoutes.get('/api/employers/profile', employer, wrap(controller.getProfile));
employerRoutes.put('/api/employers/profile', employer, validate({ body: updateEmployerProfileBody }), wrap(controller.updateProfile));
employerRoutes.post('/api/employers/upload-document', employer, upload.single('document'), wrap(controller.uploadDocument));
