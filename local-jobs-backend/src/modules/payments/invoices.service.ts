import { config } from '../../platform/config';
import { type Executor } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import type { AuthUser } from '../../platform/auth/authenticate';
import { renderInvoicePdf, type InvoiceDocument, type InvoiceSeller } from '../../platform/invoices/pdf';
import { isIntraState, splitInclusiveGst } from '../../platform/invoices/tax';
import { enqueueNotification } from '../../platform/notify/enqueue';
import { signedDocumentUrl, storageConfigured, uploadPrivateDocument } from '../../platform/storage/cloudinary';
import type { Pagination } from '../../platform/http/pagination';
import * as repo from './invoices.repository';
import { audit } from '../admin/repository';
import { can, findAdminRole } from '../admin/permissions';

type InvoiceRow = NonNullable<Awaited<ReturnType<typeof repo.findById>>>;

const seller = (): InvoiceSeller => ({
  legalName: config.SELLER_LEGAL_NAME,
  gstin: config.SELLER_GSTIN,
  address: config.SELLER_ADDRESS,
  state: config.SELLER_STATE,
});

/**
 * Issues the invoice for a payment that was just applied and queues the receipt. Call it inside
 * the transaction that ran apply_payment: the money, the invoice number and the receipt then
 * commit together or not at all.
 */
export async function issueForOrder(trx: Executor, orderId: string, now = new Date()): Promise<void> {
  const tx = await repo.findTransactionByOrder(orderId, trx);
  if (!tx) throw AppError.notFound('Payment not found');
  const buyer = await repo.findBuyer(tx.employer_id, trx);
  const split = splitInclusiveGst(Math.round(tx.amount * 100), isIntraState(buyer?.state, config.SELLER_STATE));
  const invoiceId = await repo.issue(
    {
      transactionId: tx.id,
      split,
      placeOfSupply: buyer?.state ?? config.SELLER_STATE,
      buyerGstin: buyer?.gst_number ?? null,
      buyerName: buyer?.business_name?.trim() || 'Customer',
      issuedAt: now,
    },
    trx,
  );
  const invoice = await repo.findById(invoiceId, trx);
  if (!invoice) return;
  await enqueueNotification(trx, {
    userId: tx.employer_id,
    template: 'payment_receipt',
    params: { invoiceNo: invoice.invoice_no, totalPaise: invoice.total_paise, credits: invoice.credits },
    dedupeKey: invoice.id,
  });
}

export async function listMine(employerId: string, page: Pagination) {
  const { rows, total } = await repo.listForEmployer(employerId, page);
  return { rows: rows.map(({ pdf_url, ...invoice }) => ({ ...invoice, pdf_ready: pdf_url !== null })), total };
}

const toDocument = (invoice: InvoiceRow): InvoiceDocument => ({
  invoiceNo: invoice.invoice_no,
  issuedAt: invoice.issued_at,
  buyerName: invoice.buyer_name,
  buyerGstin: invoice.buyer_gstin,
  placeOfSupply: invoice.place_of_supply_state,
  plan: invoice.plan,
  credits: invoice.credits,
  taxablePaise: invoice.taxable_paise,
  cgstPaise: invoice.cgst_paise,
  sgstPaise: invoice.sgst_paise,
  igstPaise: invoice.igst_paise,
  totalPaise: invoice.total_paise,
});

/** 'LJ/2026-27/000001' as a file name. */
const fileSafe = (invoiceNo: string) => invoiceNo.replace(/\//g, '-');

const render = (invoice: InvoiceRow) => renderInvoicePdf(toDocument(invoice), seller());

export type InvoiceDownload =
  | { kind: 'url'; url: string; expires_at: string | null }
  | { kind: 'bytes'; filename: string; pdf: Buffer };

/**
 * The owner, or an admin with billing.manage (#3): an invoice carries the buyer's GSTIN and address, so support and
 * moderators do not need it. An admin view is audited. A stored copy is served through a short-lived signed URL;
 * otherwise the PDF is rendered now.
 */
export async function download(user: AuthUser, invoiceId: string): Promise<InvoiceDownload> {
  const invoice = await repo.findById(invoiceId);
  if (!invoice) throw AppError.notFound('Invoice not found');
  if (invoice.employer_id !== user.userId) {
    if (user.role !== 'admin') throw AppError.notFound('Invoice not found');
    const role = await findAdminRole(user.userId);
    if (!role || !can(role, 'billing.manage')) throw AppError.forbidden();
    await audit({ adminId: user.userId, action: 'invoice_viewed', targetType: 'user', targetId: invoice.employer_id, details: { invoice_id: invoice.id } });
  }
  if (invoice.pdf_url && storageConfigured) {
    const signed = await signedDocumentUrl(invoice.pdf_url);
    return { kind: 'url', url: signed.url, expires_at: signed.expires_at };
  }
  return { kind: 'bytes', filename: `${fileSafe(invoice.invoice_no)}.pdf`, pdf: await render(invoice) };
}

/** Renders and stores the PDFs that do not have a copy yet. Returns how many were stored. */
export async function storePendingPdfs(conn: Executor, limit: number): Promise<number> {
  if (!storageConfigured) return 0;
  const pending = await repo.listWithoutPdf(limit, conn);
  for (const invoice of pending) {
    const ref = await uploadPrivateDocument(await render(invoice), `invoices/${invoice.employer_id}`, fileSafe(invoice.invoice_no));
    await repo.setPdfRef(invoice.id, ref, conn);
  }
  return pending.length;
}
