import { Router } from 'express';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import { requireAdminPermission as allow } from '../admin/permissions';
import * as controller from './controller';
import { updateBillingBody } from './schemas';

export const billingRoutes = Router();

billingRoutes.get('/api/billing/status', wrap(controller.status));
billingRoutes.get('/api/admin/billing', allow('billing.manage'), wrap(controller.adminGet));
billingRoutes.put('/api/admin/billing', allow('billing.manage'), validate({ body: updateBillingBody }), wrap(controller.adminUpdate));
