/**
 * Screenshot-harness stand-in for src/services/firebase-auth.ts (swapped in by
 * vite.screens.config.ts). Nothing here talks to Firebase. Code "000000" is wrong.
 */
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function preloadFirebaseAuth(): void {}

export async function sendOtp(): Promise<void> {
  await pause(150);
}

export async function confirmOtp(code: string): Promise<string> {
  await pause(150);
  if (code === '000000') throw Object.assign(new Error('mock'), { code: 'auth/invalid-verification-code' });
  return 'mock-id-token';
}

export async function getFreshIdToken(): Promise<string | null> {
  return 'mock-id-token';
}

export async function signOutFirebase(): Promise<void> {}

export function resetOtpSession(): void {}
