import type { Request, Response } from 'express';
import { currentUser } from '../../platform/auth/authenticate';
import { ok, paginated } from '../../platform/http/respond';
import type { Pagination } from '../../platform/http/pagination';
import type { CreateOrderInput, VerifyPaymentInput } from './schemas';
import * as invoices from './invoices.service';
import * as service from './service';
import type { InvoiceParams } from './schemas';

export async function packs(_req: Request, res: Response): Promise<void> {
  ok(res, service.listPacks());
}

export async function createOrder(req: Request<object, unknown, CreateOrderInput>, res: Response): Promise<void> {
  ok(res, await service.createOrder(currentUser(req).userId, req.body));
}

export async function verify(req: Request<object, unknown, VerifyPaymentInput>, res: Response): Promise<void> {
  ok(res, await service.verifyPayment(currentUser(req).userId, req.body), 'Payment verified successfully');
}

export async function credits(req: Request, res: Response): Promise<void> {
  ok(res, await service.creditSummary(currentUser(req).userId));
}

export async function webhook(req: Request<object, unknown, Buffer>, res: Response): Promise<void> {
  await service.handleWebhook(req.body, req.get('x-razorpay-signature'));
  ok(res, { status: 'ok' });
}

export async function ledger(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { page, limit } = req.query;
  const { rows, total } = await service.creditLedger(currentUser(req).userId, { page, limit });
  paginated(res, rows, { page, limit, total });
}

export async function listInvoices(req: Request<object, unknown, unknown, Pagination>, res: Response): Promise<void> {
  const { page, limit } = req.query;
  const { rows, total } = await invoices.listMine(currentUser(req).userId, { page, limit });
  paginated(res, rows, { page, limit, total });
}

export async function invoicePdf(req: Request<InvoiceParams>, res: Response): Promise<void> {
  const result = await invoices.download(currentUser(req), req.params.invoiceId);
  if (result.kind === 'url') {
    ok(res, { url: result.url, expires_at: result.expires_at });
    return;
  }
  res.type('application/pdf').attachment(result.filename).send(result.pdf);
}
