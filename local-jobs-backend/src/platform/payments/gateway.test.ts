import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../config';
import { FakeRazorpay } from '../../../test/helpers/mocks';
import { RAZORPAY_TIMEOUT_MS, hmacHex, isWebhookSignatureValid, paymentGateway, signaturesMatch } from './gateway';

const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
});

describe('payment gateway', () => {
  it('compares signatures in constant time and rejects any difference, including length', () => {
    const signature = hmacHex('secret', 'order|payment');
    expect(signaturesMatch(signature, signature)).toBe(true);
    expect(signaturesMatch(signature, signature.slice(0, -1))).toBe(false);
    const lastCharFlipped = signature.slice(0, -1) + (signature.endsWith('0') ? '1' : '0');
    expect(signaturesMatch(signature, lastCharFlipped)).toBe(false);
  });

  it('verifies a webhook over the exact raw bytes', () => {
    const raw = Buffer.from('{"event":"payment.captured",  "payload":{}}');
    const signature = hmacHex(config.RAZORPAY_WEBHOOK_SECRET as string, raw);
    expect(isWebhookSignatureValid(raw, signature)).toBe(true);
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(raw.toString())));
    expect(isWebhookSignatureValid(reserialized, signature)).toBe(false);
    expect(isWebhookSignatureValid(raw, undefined)).toBe(false);
  });

  it('rejects every webhook when no secret is configured', () => {
    const raw = Buffer.from('{}');
    const signature = hmacHex('anything', raw);
    Object.assign(config, { RAZORPAY_WEBHOOK_SECRET: undefined });
    expect(isWebhookSignatureValid(raw, signature)).toBe(false);
  });

  it('uses the mock only when explicitly enabled outside production', () => {
    Object.assign(config, { PAYMENTS_MOCK: true, NODE_ENV: 'development' });
    expect(paymentGateway().mock).toBe(true);
    Object.assign(config, { PAYMENTS_MOCK: true, NODE_ENV: 'production', RAZORPAY_KEY_ID: 'rzp_live', RAZORPAY_KEY_SECRET: 'sec' });
    expect(paymentGateway().mock).toBe(false);
  });

  it('fails closed when keys are missing and mock mode is off', () => {
    Object.assign(config, { PAYMENTS_MOCK: false, RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined });
    expect(() => paymentGateway()).toThrow(expect.objectContaining({ status: 503 }));
  });

  it('checks the checkout signature against order_id|payment_id with the key secret', () => {
    Object.assign(config, { PAYMENTS_MOCK: false, RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'key-secret' });
    const gateway = paymentGateway();
    const good = hmacHex('key-secret', 'order_1|pay_1');
    expect(gateway.isCheckoutSignatureValid('order_1', 'pay_1', good)).toBe(true);
    expect(gateway.isCheckoutSignatureValid('order_1', 'pay_2', good)).toBe(false);
  });

  it('gives the Razorpay client a 10 second timeout and turns its failure into 503', async () => {
    Object.assign(config, { PAYMENTS_MOCK: false, RAZORPAY_KEY_ID: 'rzp_timeout_key', RAZORPAY_KEY_SECRET: 'key-secret' });
    const gateway = paymentGateway();
    const client = FakeRazorpay.instances.at(-1) as FakeRazorpay;
    expect(RAZORPAY_TIMEOUT_MS).toBe(10_000);
    expect(client.api.rq.defaults.timeout).toBe(10_000);
    client.orders.create.mockRejectedValueOnce(new TypeError('timeout of 10000ms exceeded'));
    await expect(gateway.createOrder({ amountPaise: 100, receipt: 'r', notes: {} })).rejects.toMatchObject({ status: 503 });
  });
});
