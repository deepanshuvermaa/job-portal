/**
 * Razorpay behind a small interface, with a mock for local development and tests.
 * Mock mode requires NODE_ENV !== 'production' AND PAYMENTS_MOCK=true (CONTRACTS §4).
 * Missing keys outside mock mode make payments unavailable instead of silently free.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import Razorpay from 'razorpay';
import { config, paymentsMockEnabled } from '../config';
import { AppError } from '../http/app-error';

export interface CreateOrderInput {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}

export interface PaymentGateway {
  readonly mock: boolean;
  readonly publicKey: string;
  createOrder(input: CreateOrderInput): Promise<{ id: string }>;
  isCheckoutSignatureValid(orderId: string, paymentId: string, signature: string): boolean;
}

export function hmacHex(secret: string, payload: string | Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/** Constant-time comparison of two hex signatures. */
export function signaturesMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

const mockGateway: PaymentGateway = {
  mock: true,
  publicKey: 'mock_key',
  createOrder: async () => ({ id: `mock_order_${randomUUID()}` }),
  isCheckoutSignatureValid: () => true,
};

/** A checkout holds a database transaction while it waits, so a slow gateway must not hold it for long. */
export const RAZORPAY_TIMEOUT_MS = 10_000;

function razorpayGateway(keyId: string, keySecret: string): PaymentGateway {
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  // The SDK has no timeout option; its axios instance is the only place to set one.
  (client as unknown as { api: { rq: { defaults: { timeout?: number } } } }).api.rq.defaults.timeout = RAZORPAY_TIMEOUT_MS;
  return {
    mock: false,
    publicKey: keyId,
    async createOrder({ amountPaise, receipt, notes }) {
      try {
        const order = await client.orders.create({ amount: amountPaise, currency: 'INR', receipt, notes });
        return { id: order.id };
      } catch {
        // A timeout or a Razorpay error carries no message the employer can act on.
        throw AppError.unavailable('Payments are not available right now. Please try again in a moment.');
      }
    },
    isCheckoutSignatureValid(orderId, paymentId, signature) {
      return signaturesMatch(hmacHex(keySecret, `${orderId}|${paymentId}`), signature);
    },
  };
}

let cached: { key: string; gateway: PaymentGateway } | undefined;

export function paymentGateway(): PaymentGateway {
  if (paymentsMockEnabled()) return mockGateway;
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret } = config;
  if (!keyId || !keySecret) throw AppError.unavailable('Payments are not available right now');
  if (cached?.key !== keyId) cached = { key: keyId, gateway: razorpayGateway(keyId, keySecret) };
  return cached.gateway;
}

/** Verifies `x-razorpay-signature` over the exact raw request body. */
export function isWebhookSignatureValid(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = config.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  return signaturesMatch(hmacHex(secret, rawBody), signature);
}
