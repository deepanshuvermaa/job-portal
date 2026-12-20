import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const verifiers: { clear: ReturnType<typeof vi.fn>; el: HTMLElement }[] = [];
  const confirm = vi.fn();
  return {
    verifiers,
    confirm,
    signInWithPhoneNumber: vi.fn(),
    signOut: vi.fn(),
    RecaptchaVerifier: vi.fn(function (this: { clear: () => void }, _auth: unknown, el: HTMLElement) {
      const v = { clear: vi.fn(), el };
      verifiers.push(v);
      return v;
    }),
    auth: { languageCode: null as string | null, currentUser: null as null | { getIdToken: (f?: boolean) => Promise<string> }, authStateReady: vi.fn() },
  };
});

vi.mock('firebase/auth', () => ({
  RecaptchaVerifier: sdk.RecaptchaVerifier,
  signInWithPhoneNumber: sdk.signInWithPhoneNumber,
  signOut: sdk.signOut,
}));

vi.mock('../../../config/firebase', () => ({
  getFirebaseAuth: () => Promise.resolve(sdk.auth),
}));

import { confirmOtp, getFreshIdToken, resetOtpSession, sendOtp } from '../../../services/firebase-auth';

beforeEach(() => {
  sdk.verifiers.length = 0;
  document.body.innerHTML = '<div id="recaptcha-container"></div>';
  sdk.signInWithPhoneNumber.mockResolvedValue({ confirm: sdk.confirm });
  sdk.confirm.mockResolvedValue({ user: { getIdToken: () => Promise.resolve('id-token') } });
  sdk.auth.authStateReady.mockResolvedValue(undefined);
  resetOtpSession();
});

describe('services/firebase-auth', () => {
  it('sends to +91 with the chosen SMS language', async () => {
    await sendOtp('9876543210', 'recaptcha-container', 'hi');
    expect(sdk.signInWithPhoneNumber).toHaveBeenCalledWith(sdk.auth, '+919876543210', sdk.verifiers[0]);
    expect(sdk.auth.languageCode).toBe('hi');
  });

  it('recreates the reCAPTCHA verifier on a fresh element for every resend', async () => {
    await sendOtp('9876543210', 'recaptcha-container');
    await sendOtp('9876543210', 'recaptcha-container');
    expect(sdk.RecaptchaVerifier).toHaveBeenCalledTimes(2);
    expect(sdk.verifiers[0].clear).toHaveBeenCalled();
    expect(sdk.verifiers[1].el).not.toBe(sdk.verifiers[0].el);
    expect(document.getElementById('recaptcha-container')?.children).toHaveLength(1);
  });

  it('drops a failed verifier so the next attempt starts clean', async () => {
    sdk.signInWithPhoneNumber.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'auth/captcha-check-failed' }));
    await expect(sendOtp('9876543210', 'recaptcha-container')).rejects.toMatchObject({ code: 'auth/captcha-check-failed' });
    expect(sdk.verifiers[0].clear).toHaveBeenCalled();
  });

  it('confirms the code and returns an ID token', async () => {
    await sendOtp('9876543210', 'recaptcha-container');
    await expect(confirmOtp('123456')).resolves.toBe('id-token');
    expect(sdk.confirm).toHaveBeenCalledWith('123456');
  });

  it('treats a code with no pending SMS as expired', async () => {
    await expect(confirmOtp('123456')).rejects.toMatchObject({ code: 'auth/code-expired' });
  });

  it('mints a fresh token with getIdToken(true), or null without a session', async () => {
    sdk.auth.currentUser = null;
    await expect(getFreshIdToken()).resolves.toBeNull();
    const getIdToken = vi.fn().mockResolvedValue('fresh');
    sdk.auth.currentUser = { getIdToken };
    await expect(getFreshIdToken()).resolves.toBe('fresh');
    expect(getIdToken).toHaveBeenCalledWith(true);
    expect(sdk.auth.authStateReady).toHaveBeenCalled();
  });
});
