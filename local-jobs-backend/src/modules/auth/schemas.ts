import { z } from 'zod';
import { SIGNUP_ROLES } from '../../domain/constants';
import { requiredText } from '../../platform/http/validate';
import { employerProfileShape } from '../employers/schemas';
import { workerProfileShape } from '../workers/schemas';

const firebaseToken = z.string().min(1, 'Login token is required').max(5000);

/** DPDP consent record (CONTRACTS §6 A11). Timestamps are set by the server, never the client. */
const consentShape = {
  terms_accepted: z.literal(true, { errorMap: () => ({ message: 'Please accept the terms to continue' }) }),
  terms_version: requiredText(40),
  whatsapp_opt_in: z.boolean().default(false),
};

export const verifyBody = z.object({ firebaseToken, role: z.enum(SIGNUP_ROLES).optional() });
export type VerifyBody = z.infer<typeof verifyBody>;

export const registerWorkerBody = z.object({
  firebaseToken,
  ...consentShape,
  ...workerProfileShape,
  full_name: requiredText(100),
});
export type RegisterWorkerBody = z.infer<typeof registerWorkerBody>;

export const registerEmployerBody = z.object({
  firebaseToken,
  ...consentShape,
  ...employerProfileShape,
  business_name: requiredText(150),
});
export type RegisterEmployerBody = z.infer<typeof registerEmployerBody>;

export const refreshBody = z.object({ refreshToken: z.string().min(1).max(5000) });
export type RefreshBody = z.infer<typeof refreshBody>;
