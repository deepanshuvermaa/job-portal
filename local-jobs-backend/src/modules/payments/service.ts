import { CREDIT_PACKS, SUBSCRIPTION_PLANS, type SubscriptionPlan } from '../../domain/constants';
import { inTransaction, isRaised } from '../../platform/db/db';
import { AppError } from '../../platform/http/app-error';
import type { Pagination } from '../../platform/http/pagination';
import { logger } from '../../platform/logger';
import { isWebhookSignatureValid, paymentGateway } from '../../platform/payments/gateway';
import { assertEmployerPaymentsOn } from '../billing/service';
import * as invoices from './invoices.service';
import * as repo from './repository';
import { webhookEvent, type CreateOrderInput, type VerifyPaymentInput } from './schemas';

const TRANSACTION_HISTORY_LIMIT = 50;
const invalidPayment = () => new AppError('PAYMENT_INVALID', 400, 'Payment could not be verified');

export const listPacks = () => CREDIT_PACKS;

interface Product {
  price: number;
  credits: number;
  plan: SubscriptionPlan | null;
}

/** Server-side pricing only (CONTRACTS §4, §6 A1/A2). */
function resolveProduct(input: CreateOrderInput): Product {
  if (input.plan) {
    const plan = SUBSCRIPTION_PLANS.find(p => p.id === input.plan && p.price > 0);
    if (!plan) throw AppError.validation('Choose a valid paid plan');
    return { price: plan.price, credits: plan.credits_per_month, plan };
  }
  const pack = input.pack_id
    ? CREDIT_PACKS.find(p => p.id === input.pack_id)
    : CREDIT_PACKS.find(p => p.credits === input.credits);
  if (!pack) throw AppError.validation('Choose a valid credit pack');
  return { price: pack.price, credits: pack.credits, plan: null };
}

/** A pending order for the same product this recent is handed back instead of a new one (CONTRACTS A21). */
const ORDER_REUSE_MINUTES = 10;

/**
 * One checkout per product at a time: a double tap, a retry after a dropped response, or two tabs get the
 * same pending order back, so the employer can never be charged twice for one intent. The employer's
 * orders are serialised by an advisory lock held while the gateway order is created.
 */
export async function createOrder(employerId: string, input: CreateOrderInput) {
  await assertEmployerPaymentsOn();
  const product = resolveProduct(input);
  const gateway = paymentGateway();
  const plan = product.plan;
  const wanted = { employerId, amount: product.price, credits: product.credits, plan: plan?.id ?? null };
  const orderId = await inTransaction(async trx => {
    // Never wait for the lock: a waiter would hold a pool connection for as long as the gateway call takes.
    if (!(await repo.lockOrdersOf(employerId, trx))) {
      throw new AppError('CHECKOUT_IN_PROGRESS', 409, 'A payment window is already open. Finish it, or try again in a moment.');
    }
    const pending = await repo.findRecentPendingOrder(wanted, ORDER_REUSE_MINUTES, trx);
    if (pending) return pending;
    const order = await gateway.createOrder({
      amountPaise: product.price * 100,
      receipt: `ord_${Date.now()}_${employerId.slice(0, 8)}`,
      notes: { employer_id: employerId, credits: String(product.credits), plan: plan?.id ?? '' },
    });
    await repo.insertOrder({ ...wanted, orderId: order.id }, trx);
    if (plan) {
      await repo.insertPendingSubscription(
        { employerId, orderId: order.id, plan: plan.id, price: plan.price, creditsPerMonth: plan.credits_per_month, maxActiveJobs: plan.max_active_jobs },
        trx,
      );
    }
    return order.id;
  });
  return {
    orderId,
    amount: product.price,
    currency: 'INR',
    credits: product.credits,
    plan: product.plan?.id ?? null,
    key: gateway.publicKey,
    ...(gateway.mock ? { mock: true } : {}),
  };
}

/**
 * apply_payment, then the invoice and receipt in the same transaction: a paid order never exists
 * without its invoice. A repeat call credits nothing and issues nothing.
 */
function settleOrder(orderId: string, paymentId: string, employerId: string | null): Promise<number> {
  return inTransaction(async trx => {
    const creditsAdded = await repo.applyPayment(orderId, paymentId, employerId, trx);
    if (creditsAdded > 0) await invoices.issueForOrder(trx, orderId);
    return creditsAdded;
  });
}

/**
 * Verifies the checkout signature and completes the order through apply_payment, which is
 * idempotent: a repeat returns credits_added 0. A bad signature never marks the order failed.
 */
export async function verifyPayment(employerId: string, input: VerifyPaymentInput) {
  const transaction = await repo.findTransaction(input.razorpay_order_id);
  if (!transaction || transaction.employer_id !== employerId) throw invalidPayment();
  const signatureOk = paymentGateway().isCheckoutSignatureValid(
    input.razorpay_order_id,
    input.razorpay_payment_id,
    input.razorpay_signature,
  );
  if (!signatureOk) throw invalidPayment();
  const creditsAdded = await settleOrder(input.razorpay_order_id, input.razorpay_payment_id, employerId);
  // CONTRACTS §6 A16: the plan is reported only by the call that activated it; a replay is { 0, null }.
  return { credits_added: creditsAdded, plan: creditsAdded > 0 ? transaction.plan : null };
}

export async function creditSummary(employerId: string) {
  const [balance, transactions] = await Promise.all([
    repo.findBalance(employerId),
    repo.listTransactions(employerId, TRANSACTION_HISTORY_LIMIT),
  ]);
  return {
    credits_remaining: balance?.credits_remaining ?? 0,
    credits_used: balance?.credits_used ?? 0,
    transactions,
  };
}

async function onPaymentCaptured(orderId: string, paymentId: string): Promise<void> {
  try {
    await settleOrder(orderId, paymentId, null);
  } catch (err) {
    // An order this API never created: acknowledge so Razorpay stops retrying.
    if (!isRaised(err, 'PAYMENT_INVALID')) throw err;
    logger.warn({ orderId }, 'webhook for an unknown or invalid order');
  }
}

function parseJson(raw: Buffer): unknown {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    return undefined;
  }
}

/** The webhook is the backstop for verify. Unknown or malformed events are acknowledged and ignored. */
export async function handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<void> {
  if (!Buffer.isBuffer(rawBody) || !isWebhookSignatureValid(rawBody, signature)) throw invalidPayment();
  const parsed = webhookEvent.safeParse(parseJson(rawBody));
  if (!parsed.success) return;
  const { event, payload } = parsed.data;
  const payment = payload.payment?.entity;

  if ((event === 'payment.captured' || event === 'order.paid') && payment?.order_id) {
    await onPaymentCaptured(payment.order_id, payment.id);
  } else if (event === 'payment.failed' && payment?.order_id) {
    await repo.markFailed(payment.order_id);
  }
  // Plans are one-off orders (settled above), never Razorpay subscriptions, so `subscription.*`
  // events are acknowledged and ignored like any other.

}

export const creditLedger = (employerId: string, page: Pagination) => repo.listLedger(employerId, page);
