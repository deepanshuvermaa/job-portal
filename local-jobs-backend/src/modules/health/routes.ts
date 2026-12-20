import { Router } from 'express';
import { wrap } from '../../platform/http/respond';
import * as controller from './controller';

export const healthRoutes = Router();

/** Liveness: the process is up. */
healthRoutes.get('/health', wrap(controller.health));
/** Readiness: the database answers. */
healthRoutes.get('/ready', wrap(controller.ready));
