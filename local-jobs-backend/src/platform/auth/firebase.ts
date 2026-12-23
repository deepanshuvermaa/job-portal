/**
 * Firebase Admin, used only to verify phone-OTP ID tokens. With FIREBASE_AUTH_EMULATOR_HOST set
 * (never in production; config refuses to boot) it trusts the local emulator instead.
 */
import { randomUUID } from 'node:crypto';
import admin from 'firebase-admin';
import { z } from 'zod';
import { config } from '../config';
import { AppError } from '../http/app-error';
import { logger } from '../logger';

const serviceAccountSchema = z.object({
  project_id: z.string(),
  client_email: z.string(),
  private_key: z.string(),
});

let ready = false;

export function initFirebase(): void {
  if (ready || admin.apps.length > 0) {
    ready = true;
    return;
  }
  if (config.FIREBASE_AUTH_EMULATOR_HOST) {
    admin.initializeApp({ projectId: config.FIREBASE_PROJECT_ID });
    ready = true;
    logger.warn('Firebase Admin is using the Auth emulator');
    return;
  }
  if (!config.FIREBASE_SERVICE_ACCOUNT) {
    logger.warn('Firebase is not configured; phone login is unavailable');
    return;
  }
  let serviceAccount: z.infer<typeof serviceAccountSchema>;
  try {
    serviceAccount = serviceAccountSchema.parse(JSON.parse(config.FIREBASE_SERVICE_ACCOUNT));
  } catch {
    // Never echo the value: it is a private key.
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not a valid service-account JSON');
  }
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: serviceAccount.project_id,
      clientEmail: serviceAccount.client_email,
      privateKey: serviceAccount.private_key,
    }),
    projectId: config.FIREBASE_PROJECT_ID,
  });
  ready = true;
}

export interface VerifiedPhone {
  uid: string;
  /** Ten-digit Indian number without the +91 prefix. */
  phone: string;
}

/** The only numbers that may sign in (#18): Indian mobiles. Firebase will verify any country's number. */
const INDIAN_MOBILE = /^\+91([6-9]\d{9})$/;

export async function verifyPhoneIdToken(idToken: string): Promise<VerifiedPhone> {
  if (!ready) throw AppError.unavailable('Login is temporarily unavailable');
  let decoded: { uid: string; phone_number?: string };
  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch {
    throw AppError.unauthorized('The login code has expired. Please try again.');
  }
  if (!decoded.phone_number) throw AppError.validation('Phone number not found in login token');
  const mobile = INDIAN_MOBILE.exec(decoded.phone_number);
  if (!mobile) throw new AppError('PHONE_NOT_SUPPORTED', 400, 'Only Indian mobile numbers (+91) can sign in');
  return { uid: decoded.uid, phone: mobile[1] };
}

/**
 * The Firebase login id for this number, creating the login if there is none, for an account an admin opens on
 * someone's behalf. It becomes the account id, the same id the person's own OTP sign-in would have made, so erasure
 * later deletes the right login. Without Firebase (local development only: production refuses to boot without it)
 * there is no login to match, so the id is random.
 */
export async function firebaseUidForPhone(phone10: string): Promise<string> {
  if (!ready) return randomUUID();
  const phoneNumber = `+91${phone10}`;
  const auth = admin.auth();
  const code = (err: unknown) => (err as { code?: string }).code;
  try {
    return (await auth.getUserByPhoneNumber(phoneNumber)).uid;
  } catch (err) {
    if (code(err) !== 'auth/user-not-found') throw err;
  }
  try {
    return (await auth.createUser({ phoneNumber })).uid;
  } catch (err) {
    // Someone signed in with this number between the two calls.
    if (code(err) !== 'auth/phone-number-already-exists') throw err;
    return (await auth.getUserByPhoneNumber(phoneNumber)).uid;
  }
}

/**
 * Removes the Firebase Auth user so the same phone number can sign up fresh. A user that is already
 * gone counts as removed, so a retry after a half-finished run succeeds. Returns `unconfigured`
 * when Firebase is not set up (local development), so the caller can skip and log.
 */
export async function deleteFirebaseUser(uid: string): Promise<'deleted' | 'unconfigured'> {
  if (!ready) return 'unconfigured';
  try {
    await admin.auth().deleteUser(uid);
  } catch (err) {
    if ((err as { code?: string }).code !== 'auth/user-not-found') throw err;
  }
  return 'deleted';
}
