import { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { upload } from '../../platform/http/upload';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { voiceUpload } from './voice';
import { browseWorkersQuery, updateWorkerProfileBody } from './schemas';

export const workerRoutes = Router();
const worker = [authenticate, requireRole('worker')];

workerRoutes.get('/api/workers/profile', worker, wrap(controller.getProfile));
workerRoutes.put('/api/workers/profile', worker, validate({ body: updateWorkerProfileBody }), wrap(controller.updateProfile));
workerRoutes.post('/api/workers/upload-document', worker, upload.single('document'), wrap(controller.uploadDocument));
workerRoutes.post('/api/workers/voice-intro', worker, voiceUpload.single('audio'), wrap(controller.uploadVoiceIntro));
workerRoutes.delete('/api/workers/voice-intro', worker, wrap(controller.removeVoiceIntro));
workerRoutes.get(
  '/api/employers/workers/browse',
  authenticate,
  requireRole('employer'),
  validate({ query: browseWorkersQuery }),
  wrap(controller.browse),
);
