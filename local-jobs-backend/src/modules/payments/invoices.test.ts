import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { asAdminRole } from '../../../test/helpers/admin';
import { as, db, useSeededDatabase } from '../../../test/helpers/db-test';
import { IDS } from '../../../test/helpers/fixtures';
import { config } from '../../platform/config';
import { hmacHex } from '../../platform/payments/gateway';

useSeededDatabase();

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

const verify = (orderId: string, paymentId = 'pay_1', persona: 'employer' | 'otherEmployer' = 'employer') =>
  as(persona).post('/api/payments/verify').send({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: 'mock' });
const invoices = () => db.selectFrom('invoices').selectAll().orderBy('invoice_no').execute();

/** The financial year label the database should have chosen for "now" in IST. */
function currentFy(): string {
  const ist = new Date(Date.now() + 330 * 60_000);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

async function newTransactions(count: number, employerId: string = IDS.E1, tag = 'a'): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`
    insert into credit_transactions (employer_id, amount, credits, razorpay_order_id, status)
    select ${employerId}, 499, 15, ${'order_' + tag + '_'} || n, 'completed' from generate_series(1, ${count}::int) n
    returning id`.execute(db);
  return rows.map(r => r.id);
}

const issue = (txId: string, split = [42288, 3806, 3806, 0], issuedAt = new Date()) =>
  sql<{ id: string }>`
    select issue_invoice(${txId}::uuid, ${split[0]}, ${split[1]}, ${split[2]}, ${split[3]}, 'Maharashtra', null, 'Acme', ${issuedAt}) as id`.execute(db);

describe('invoice on payment', () => {
  it('issues a GST-inclusive invoice with CGST+SGST for a buyer in the seller state, and queues the receipt', async () => {
    const res = await verify(IDS.ORDER_E1);
    expect(res.body.data).toEqual({ credits_added: 5, plan: null });
    const [invoice] = await invoices();
    expect(invoice).toMatchObject({
      invoice_no: `LJ/${currentFy()}/000001`,
      employer_id: IDS.E1,
      credits: 5,
      total_paise: 14_900,
      taxable_paise: 12_627,
      cgst_paise: 1136,
      sgst_paise: 1137,
      igst_paise: 0,
      place_of_supply_state: 'Maharashtra',
      buyer_gstin: '27ABCDE1234F1Z5',
      buyer_name: 'Acme Logistics',
      pdf_url: null,
    });
    expect(invoice.taxable_paise + invoice.cgst_paise + invoice.sgst_paise + invoice.igst_paise).toBe(invoice.total_paise);
    const outbox = await db.selectFrom('notification_outbox').selectAll().where('template', '=', 'payment_receipt').execute();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ user_id: IDS.E1, params: { invoiceNo: invoice.invoice_no, totalPaise: 14_900, credits: 5 } });
  });

  it('uses IGST for a buyer in another state', async () => {
    await db.updateTable('employer_profiles').set({ state: 'Gujarat' }).where('user_id', '=', IDS.E1).execute();
    await verify(IDS.ORDER_E1);
    const [invoice] = await invoices();
    expect(invoice).toMatchObject({ taxable_paise: 12_627, cgst_paise: 0, sgst_paise: 0, igst_paise: 2273, place_of_supply_state: 'Gujarat' });
  });

  it('follows SELLER_STATE from the environment', async () => {
    Object.assign(config, { SELLER_STATE: 'Madhya Pradesh' });
    await verify(IDS.ORDER_E1);
    expect((await invoices())[0]).toMatchObject({ cgst_paise: 0, sgst_paise: 0, igst_paise: 2273 });
  });

  it('issues exactly one invoice and one receipt when verify is replayed or raced', async () => {
    const results = await Promise.all([verify(IDS.ORDER_E1), verify(IDS.ORDER_E1), verify(IDS.ORDER_E1)]);
    expect(results.map(r => r.body.data.credits_added).sort()).toEqual([0, 0, 5]);
    expect(await invoices()).toHaveLength(1);
    expect(await db.selectFrom('notification_outbox').selectAll().where('template', '=', 'payment_receipt').execute()).toHaveLength(1);
  });

  it('does not double-issue when the webhook and verify race', async () => {
    Object.assign(config, { RAZORPAY_WEBHOOK_SECRET: 'wh-secret' });
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_w', order_id: IDS.ORDER_E1 } } } });
    const hook = as('employer')
      .post('/api/payments/webhook')
      .set('content-type', 'application/json')
      .set('x-razorpay-signature', hmacHex('wh-secret', body))
      .send(body);
    await Promise.all([hook, verify(IDS.ORDER_E1)]);
    expect(await invoices()).toHaveLength(1);
  });

  it('records a plan purchase on the invoice', async () => {
    const order = await as('employer').post('/api/payments/create-order').send({ plan: 'starter' });
    await verify(order.body.data.orderId, 'pay_plan');
    expect((await invoices())[0]).toMatchObject({ plan: 'starter', credits: 15, total_paise: 49_900 });
  });

  it('issues nothing for a payment that failed verification', async () => {
    const res = await as('otherEmployer').post('/api/payments/verify').send({ razorpay_order_id: IDS.ORDER_E1, razorpay_payment_id: 'p', razorpay_signature: 'mock' });
    expect(res.status).toBe(400);
    expect(await invoices()).toHaveLength(0);
  });
});

describe('issue_invoice numbering', () => {
  it('gives parallel connections distinct, sequential, gap-free numbers', async () => {
    const ids = await newTransactions(12);
    await Promise.all(ids.map(id => issue(id)));
    const numbers = (await invoices()).map(i => i.invoice_no);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => `LJ/${currentFy()}/${String(i + 1).padStart(6, '0')}`));
    const counter = await db.selectFrom('invoice_counters').selectAll().executeTakeFirstOrThrow();
    expect(counter).toEqual({ financial_year: currentFy(), last_number: 12 });
  });

  it('is idempotent per transaction, even in parallel, and burns no number', async () => {
    const [id] = await newTransactions(1);
    const ids = await Promise.all([issue(id), issue(id), issue(id)]);
    expect(new Set(ids.map(r => r.rows[0].id)).size).toBe(1);
    expect(await invoices()).toHaveLength(1);
    const [next] = await newTransactions(1, IDS.E2, 'b');
    await issue(next);
    expect((await invoices()).map(i => i.invoice_no.slice(-6))).toEqual(['000001', '000002']);
  });

  it('restarts at 000001 on 1 April IST and keeps counting inside a year', async () => {
    const [a, b, c] = await newTransactions(3);
    await issue(a, undefined, new Date('2027-03-31T18:29:00Z')); // 31 Mar 23:59 IST
    await issue(b, undefined, new Date('2027-03-31T18:31:00Z')); // 1 Apr 00:01 IST
    await issue(c, undefined, new Date('2027-03-31T18:32:00Z'));
    expect((await invoices()).map(i => i.invoice_no)).toEqual(['LJ/2026-27/000001', 'LJ/2027-28/000001', 'LJ/2027-28/000002']);
  });

  it('refuses a split that mixes CGST/SGST with IGST', async () => {
    const [id] = await newTransactions(1);
    // Sums to the ₹499 paid, so only the CHECK on mixed tax kinds can refuse it.
    await expect(issue(id, [42288, 1903, 1903, 3806])).rejects.toMatchObject({ code: '23514' });
    expect(await invoices()).toHaveLength(0);
  });

  it('refuses parts that do not add up to the amount paid, and an unpaid transaction', async () => {
    const [paid] = await newTransactions(1);
    await expect(issue(paid, [42288, 3806, 3806, 1])).rejects.toThrow('PAYMENT_INVALID');
    const [pending] = await newTransactions(1, IDS.E1, 'p');
    await sql`update credit_transactions set status = 'pending' where id = ${pending}::uuid`.execute(db);
    await expect(issue(pending)).rejects.toThrow('PAYMENT_INVALID');
    expect(await invoices()).toHaveLength(0);
  });

  it('rolls the number back with its transaction, leaving no gap', async () => {
    const [a, b] = await newTransactions(2);
    await expect(
      db.transaction().execute(async trx => {
        await sql`select issue_invoice(${a}::uuid, 42288, 3806, 3806, 0, 'Maharashtra', null, 'Acme', now())`.execute(trx);
        throw new Error('payment step failed');
      }),
    ).rejects.toThrow('payment step failed');
    await issue(b);
    expect((await invoices()).map(i => i.invoice_no.slice(-6))).toEqual(['000001']);
  });
});

describe('invoice endpoints', () => {
  const seedTwo = async () => {
    await verify(IDS.ORDER_E1);
    const order = await as('otherEmployer').post('/api/payments/create-order').send({ pack_id: 'pack_5' });
    await as('otherEmployer')
      .post('/api/payments/verify')
      .send({ razorpay_order_id: order.body.data.orderId, razorpay_payment_id: 'pay_e2', razorpay_signature: 'mock' });
  };

  it('lists only the caller\'s invoices, newest first, with pagination', async () => {
    await seedTwo();
    const res = await as('employer').get('/api/payments/invoices');
    expect(res.status).toBe(200);
    expect(res.body.pagination).toMatchObject({ page: 1, total: 1 });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ total_paise: 14_900, pdf_ready: false });
    expect(res.body.data[0]).not.toHaveProperty('pdf_url');
  });

  it('serves the PDF to its owner and to an admin, and hides it from everyone else', async () => {
    await seedTwo();
    const [mine] = (await as('employer').get('/api/payments/invoices')).body.data;
    const pdf = await as('employer').get(`/api/payments/invoices/${mine.id}/pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await as('admin').get(`/api/payments/invoices/${mine.id}/pdf`)).status).toBe(200);
    expect((await as('otherEmployer').get(`/api/payments/invoices/${mine.id}/pdf`)).status).toBe(404);
    expect((await as('worker').get(`/api/payments/invoices/${mine.id}/pdf`)).status).toBe(403);
  });

  it('#3: only billing.manage admins may open another employer\'s invoice, and each view is audited', async () => {
    await verify(IDS.ORDER_E1);
    const [mine] = (await as('employer').get('/api/payments/invoices')).body.data;
    for (const role of ['support', 'moderator'] as const) {
      expect((await (await asAdminRole(role)).get(`/api/payments/invoices/${mine.id}/pdf`)).status).toBe(403);
    }
    expect((await as('admin').get(`/api/payments/invoices/${mine.id}/pdf`)).status).toBe(200);
    const rows = await db.selectFrom('admin_logs').select(['admin_id', 'target_user_id', 'details']).where('action', '=', 'invoice_viewed').execute();
    expect(rows).toEqual([{ admin_id: IDS.A1, target_user_id: IDS.E1, details: { invoice_id: mine.id } }]);
  });
});

describe('GET /api/payments/ledger', () => {
  it('pages through the caller\'s own credit history', async () => {
    await verify(IDS.ORDER_E1);
    await sql`select spend_credit(${IDS.E1}, 'contact_unlock', 'e1:w1')`.execute(db);
    await sql`select spend_credit(${IDS.E2}, 'contact_unlock', 'e2:w1')`.execute(db);
    const res = await as('employer').get('/api/payments/ledger?limit=1');
    expect(res.body.pagination).toMatchObject({ limit: 1, total: 2, totalPages: 2 });
    expect(res.body.data).toHaveLength(1);
    const all = (await as('employer').get('/api/payments/ledger')).body.data;
    expect(all.map((r: { reason: string }) => r.reason).sort()).toEqual(['contact_unlock', 'payment']);
    expect(all[0]).not.toHaveProperty('employer_id');
  });
});
