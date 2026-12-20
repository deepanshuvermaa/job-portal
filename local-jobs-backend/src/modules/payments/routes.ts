import express, { Router } from 'express';
import { authenticate, requireRole } from '../../platform/auth/authenticate';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { paginationQuery } from '../../platform/http/pagination';
import { createOrderBody, invoiceParams, verifyPaymentBody } from './schemas';

export const paymentRoutes = Router();
const employer = [authenticate, requireRole('employer')];

paymentRoutes.get('/api/payments/packs', wrap(controller.packs));
paymentRoutes.post('/api/payments/create-order', employer, validate({ body: createOrderBody }), wrap(controller.createOrder));
paymentRoutes.post('/api/payments/verify', employer, validate({ body: verifyPaymentBody }), wrap(controller.verify));
paymentRoutes.get('/api/payments/credits', employer, wrap(controller.credits));
paymentRoutes.get('/api/payments/ledger', employer, validate({ query: paginationQuery }), wrap(controller.ledger));
paymentRoutes.get('/api/payments/invoices', employer, validate({ query: paginationQuery }), wrap(controller.listInvoices));
paymentRoutes.get(
  '/api/payments/invoices/:invoiceId/pdf',
  [authenticate, requireRole('employer', 'admin')],
  validate({ params: invoiceParams }),
  wrap(controller.invoicePdf),
);

/** Mounted before express.json(): the signature covers the exact raw bytes. */
export const paymentWebhookRoutes = Router();
paymentWebhookRoutes.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json', limit: '1mb' }),
  wrap(controller.webhook),
);
