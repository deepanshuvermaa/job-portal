import { z } from 'zod';

/** Any client-sent amount is ignored: prices come only from CREDIT_PACKS and SUBSCRIPTION_PLANS. */
export const createOrderBody = z
  .object({
    pack_id: z.string().trim().max(50).optional(),
    credits: z.coerce.number().int().positive().max(10_000).optional(),
    plan: z.string().trim().max(50).optional(),
  })
  .refine(body => body.pack_id || body.credits || body.plan, 'Choose a credit pack or a plan');
export type CreateOrderInput = z.infer<typeof createOrderBody>;

export const verifyPaymentBody = z.object({
  razorpay_order_id: z.string().trim().min(1).max(100),
  razorpay_payment_id: z.string().trim().min(1).max(100),
  razorpay_signature: z.string().trim().min(1).max(256),
});
export type VerifyPaymentInput = z.infer<typeof verifyPaymentBody>;

const entity = <T extends z.ZodRawShape>(shape: T) => z.object({ entity: z.object(shape) }).optional();

/** The subset of Razorpay webhook payloads the API acts on. */
export const webhookEvent = z.object({
  event: z.string(),
  payload: z.object({
    payment: entity({ id: z.string(), order_id: z.string().nullable().optional() }),
  }),
});

export const invoiceParams = z.object({ invoiceId: z.string().uuid() });
export type InvoiceParams = z.infer<typeof invoiceParams>;
