import { z } from 'zod';
import { SIGNUP_ROLES } from '../../domain/constants';
import { mobileNumber, requiredText } from '../../platform/http/validate';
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

/** Long enough to resist guessing, short enough to type on a phone. Checked against the phone number in the service. */
export const newPassword = z.string().min(8, 'Use at least 8 characters').max(128, 'Use at most 128 characters');

export const passwordLoginBody = z.object({ phone: mobileNumber, password: z.string().min(1, 'Enter your password').max(128) });
export type PasswordLoginBody = z.infer<typeof passwordLoginBody>;

/** `current_password` is needed once the account has a password, unless the session began with an OTP (see setOwnPassword). */
export const setPasswordBody = z.object({ current_password: z.string().max(128).optional(), new_password: newPassword });
export type SetPasswordBody = z.infer<typeof setPasswordBody>;

export const refreshBody = z.object({ refreshToken: z.string().min(1).max(5000) });
export type RefreshBody = z.infer<typeof refreshBody>;
