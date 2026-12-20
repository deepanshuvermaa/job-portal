import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';
import type { TaxSplit } from '../../platform/invoices/tax';

const INVOICE_COLUMNS = [
  'id',
  'invoice_no',
  'employer_id',
  'plan',
  'credits',
  'taxable_paise',
  'cgst_paise',
  'sgst_paise',
  'igst_paise',
  'total_paise',
  'place_of_supply_state',
  'buyer_gstin',
  'buyer_name',
  'issued_at',
  'pdf_url',
] as const;

export function findTransactionByOrder(orderId: string, conn: Executor) {
  return conn
    .selectFrom('credit_transactions')
    .select(['id', 'employer_id', 'amount'])
    .where('razorpay_order_id', '=', orderId)
    .executeTakeFirst();
}

/** The buyer details printed on the invoice, as they are at the time of payment. */
export function findBuyer(employerId: string, conn: Executor) {
  return conn
    .selectFrom('employer_profiles')
    .select(['business_name', 'state', 'gst_number'])
    .where('user_id', '=', employerId)
    .executeTakeFirst();
}

export interface NewInvoice {
  transactionId: string;
  split: TaxSplit;
  placeOfSupply: string | null;
  buyerGstin: string | null;
  buyerName: string;
  issuedAt: Date;
}

/** issue_invoice is idempotent per transaction and numbers invoices under a row lock. */
export async function issue(invoice: NewInvoice, conn: Executor): Promise<string> {
  const { split } = invoice;
  const { rows } = await sql<{ id: string }>`
    select issue_invoice(
      ${invoice.transactionId}::uuid, ${split.taxablePaise}, ${split.cgstPaise}, ${split.sgstPaise}, ${split.igstPaise},
      ${invoice.placeOfSupply}, ${invoice.buyerGstin}, ${invoice.buyerName}, ${invoice.issuedAt}) as id`.execute(conn);
  return rows[0].id;
}

export function findById(invoiceId: string, conn: Executor = db) {
  return conn.selectFrom('invoices').select(INVOICE_COLUMNS).where('id', '=', invoiceId).executeTakeFirst();
}

export async function listForEmployer(employerId: string, page: Pagination) {
  const [rows, count] = await Promise.all([
    db
      .selectFrom('invoices')
      .select(INVOICE_COLUMNS)
      .where('employer_id', '=', employerId)
      .orderBy('issued_at', 'desc')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    db
      .selectFrom('invoices')
      .select(eb => eb.fn.countAll<number>().as('total'))
      .where('employer_id', '=', employerId)
      .executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}

export function listWithoutPdf(limit: number, conn: Executor) {
  return conn.selectFrom('invoices').select(INVOICE_COLUMNS).where('pdf_url', 'is', null).orderBy('issued_at').limit(limit).execute();
}

/** Only sets the reference once, so a retried job cannot overwrite a stored copy. */
export async function setPdfRef(invoiceId: string, ref: string, conn: Executor): Promise<void> {
  await conn.updateTable('invoices').set({ pdf_url: ref }).where('id', '=', invoiceId).where('pdf_url', 'is', null).execute();
}
