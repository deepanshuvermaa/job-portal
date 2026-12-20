import type { ConfirmationResult, RecaptchaVerifier } from 'firebase/auth';
import { getFirebaseAuth } from '../config/firebase';

/**
 * Phone OTP over Firebase. The SDK is loaded on demand (dynamic import), so nothing from
 * `firebase/*` lands in the entry chunk. Errors are re-thrown untouched so the caller can
 * map `error.code` to a friendly message. Nothing here logs, and no token is persisted.
 */

let verifier: RecaptchaVerifier | null = null;
let confirmation: ConfirmationResult | null = null;

function codedError(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

/** Warm the SDK while the user types, so "Get OTP" doesn't wait on the download. */
export function preloadFirebaseAuth(): void {
  getFirebaseAuth().catch(() => {
    // Retried on send.
  });
}

function disposeVerifier(): void {
  if (verifier) {
    try {
      verifier.clear();
    } catch {
      // Already cleared or never rendered.
    }
  }
  verifier = null;
}

/**
 * Sends a code to +91 `phone10`. Every call builds a new invisible reCAPTCHA verifier on a
 * fresh element inside `recaptchaHostId`, so resend never reuses a spent verifier.
 */
export async function sendOtp(phone10: string, recaptchaHostId: string, languageCode?: string): Promise<void> {
  const auth = await getFirebaseAuth();
  const { RecaptchaVerifier: Verifier, signInWithPhoneNumber } = await import('firebase/auth');

  const host = document.getElementById(recaptchaHostId);
  if (!host) throw codedError('auth/internal-error');

  disposeVerifier();
  confirmation = null;
  host.replaceChildren();
  const el = document.createElement('div');
  host.appendChild(el);

  if (languageCode) auth.languageCode = languageCode;

  verifier = new Verifier(auth, el, { size: 'invisible' });
  try {
    confirmation = await signInWithPhoneNumber(auth, `+91${phone10}`, verifier);
  } catch (err) {
    disposeVerifier();
    throw err;
  }
}

/** Confirms the SMS code and returns a Firebase ID token for the backend. */
export async function confirmOtp(code: string): Promise<string> {
  if (!confirmation) throw codedError('auth/code-expired');
  const result = await confirmation.confirm(code);
  confirmation = null;
  disposeVerifier();
  return result.user.getIdToken();
}

/**
 * A freshly minted ID token for the signed-in Firebase user (used at signup submit, which
 * can happen long after the OTP). Waits for Firebase to restore its session after a reload.
 * Returns null when there is no Firebase session any more.
 */
export async function getFreshIdToken(): Promise<string | null> {
  const auth = await getFirebaseAuth();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken(true);
}

/** Ends the Firebase session once the backend has issued its own tokens. */
export async function signOutFirebase(): Promise<void> {
  confirmation = null;
  disposeVerifier();
  try {
    const auth = await getFirebaseAuth();
    const { signOut } = await import('firebase/auth');
    await signOut(auth);
  } catch {
    // Best effort.
  }
}

export function resetOtpSession(): void {
  confirmation = null;
  disposeVerifier();
}
