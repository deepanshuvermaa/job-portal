import { sql } from 'kysely';
import { db, type Executor } from '../../platform/db/db';
import { offsetOf, type Pagination } from '../../platform/http/pagination';

export async function insertOrder(
  order: { employerId: string; orderId: string; amount: number; credits: number; plan: string | null },
  conn: Executor,
): Promise<void> {
  await conn
    .insertInto('credit_transactions')
    .values({
      employer_id: order.employerId,
      razorpay_order_id: order.orderId,
      amount: order.amount,
      credits: order.credits,
      plan: order.plan,
      status: 'pending',
    })
    .execute();
}

/** Serialises one employer's checkouts until the transaction ends. */
export async function lockOrdersOf(employerId: string, conn: Executor): Promise<boolean> {
  const { rows } = await sql<{ locked: boolean }>`select pg_try_advisory_xact_lock(hashtextextended(${'order:' + employerId}, 0)) as locked`.execute(conn);
  return rows[0].locked;
}

/** The newest pending order for exactly this product, if it was created within `minutes`. */
export async function findRecentPendingOrder(
  order: { employerId: string; amount: number; credits: number; plan: string | null },
  minutes: number,
  conn: Executor,
): Promise<string | null> {
  const row = await conn
    .selectFrom('credit_transactions')
    .select('razorpay_order_id')
    .where('employer_id', '=', order.employerId)
    .where('status', '=', 'pending')
    .where('amount', '=', order.amount)
    .where('credits', '=', order.credits)
    .where(eb => (order.plan === null ? eb('plan', 'is', null) : eb('plan', '=', order.plan)))
    .where('razorpay_order_id', 'is not', null)
    .where('created_at', '>', sql<Date>`now() - make_interval(mins => ${minutes})`)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.razorpay_order_id ?? null;
}

export async function insertPendingSubscription(
  sub: { employerId: string; orderId: string; plan: string; price: number; creditsPerMonth: number; maxActiveJobs: number },
  conn: Executor,
): Promise<void> {
  await conn
    .insertInto('subscriptions')
    .values({
      employer_id: sub.employerId,
      razorpay_order_id: sub.orderId,
      plan: sub.plan,
      price: sub.price,
      credits_per_month: sub.creditsPerMonth,
      max_active_jobs: sub.maxActiveJobs,
      status: 'pending',
    })
    .execute();
}

export function findTransaction(orderId: string) {
  return db
    .selectFrom('credit_transactions')
    .select(['id', 'employer_id', 'status', 'credits', 'plan'])
    .where('razorpay_order_id', '=', orderId)
    .executeTakeFirst();
}

/**
 * Completes the order and credits the employer atomically. Returns the credits added (0 when the
 * order was already completed). Raises PAYMENT_INVALID for unknown or mismatched orders.
 */
export async function applyPayment(orderId: string, paymentId: string, employerId: string | null, conn: Executor): Promise<number> {
  const { rows } = await sql<{ credits: number }>`
    select apply_payment(${orderId}, ${paymentId}, ${employerId}) as credits`.execute(conn);
  return rows[0].credits;
}

/** Only a signed `payment.failed` webhook may fail an order, and only while it is pending. */
export async function markFailed(orderId: string): Promise<void> {
  await db
    .updateTable('credit_transactions')
    .set({ status: 'failed' })
    .where('razorpay_order_id', '=', orderId)
    .where('status', '=', 'pending')
    .execute();
}

/** Idempotent per (reason, ref_id) (CONTRACTS §6 A5). */
export async function grantCredits(
  grant: { employerId: string; amount: number; reason: string; refId: string },
  conn: Executor = db,
): Promise<void> {
  await sql`select grant_credits(${grant.employerId}, ${grant.amount}, ${grant.reason}, ${grant.refId})`.execute(conn);
}

export function findBalance(employerId: string) {
  return db
    .selectFrom('credits')
    .select(['credits_remaining', 'credits_used'])
    .where('employer_id', '=', employerId)
    .executeTakeFirst();
}

export function listTransactions(employerId: string, limit: number) {
  return db
    .selectFrom('credit_transactions')
    .select(['id', 'amount', 'credits', 'plan', 'razorpay_order_id', 'razorpay_payment_id', 'status', 'created_at'])
    .where('employer_id', '=', employerId)
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute();
}

export async function listLedger(employerId: string, page: Pagination) {
  const [rows, count] = await Promise.all([
    db
      .selectFrom('credit_ledger')
      .select(['id', 'delta', 'balance_after', 'reason', 'created_at'])
      .where('employer_id', '=', employerId)
      .orderBy('created_at', 'desc')
      .orderBy('id')
      .limit(page.limit)
      .offset(offsetOf(page))
      .execute(),
    db
      .selectFrom('credit_ledger')
      .select(eb => eb.fn.countAll<number>().as('total'))
      .where('employer_id', '=', employerId)
      .executeTakeFirstOrThrow(),
  ]);
  return { rows, total: count.total };
}
