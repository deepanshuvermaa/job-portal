import { describe, expect, it } from 'vitest';
import { AuthFlowError, authErrorCode, authErrorMessage, mapAuthError } from '../errors';
import { backendError, firebaseError } from '../test/render';

/** Plan §4 error table, verbatim. */
const TABLE: { cause: unknown; en: string; hi: string }[] = [
  {
    cause: firebaseError('auth/invalid-phone-number'),
    en: 'Enter a valid 10-digit mobile number',
    hi: 'सही 10 अंकों का मोबाइल नंबर डालें',
  },
  {
    cause: firebaseError('auth/invalid-verification-code'),
    en: 'Wrong code. Check the SMS and try again',
    hi: 'कोड गलत है। SMS देखकर दोबारा डालें',
  },
  {
    cause: firebaseError('auth/code-expired'),
    en: 'Code expired. Tap Resend',
    hi: 'कोड पुराना हो गया। "दोबारा भेजें" दबाएँ',
  },
  {
    cause: firebaseError('auth/too-many-requests'),
    en: 'Too many attempts. Please try after some time',
    hi: 'बहुत ज़्यादा कोशिशें। कुछ देर बाद कोशिश करें',
  },
  {
    cause: firebaseError('auth/quota-exceeded'),
    en: 'Too many attempts. Please try after some time',
    hi: 'बहुत ज़्यादा कोशिशें। कुछ देर बाद कोशिश करें',
  },
  {
    cause: firebaseError('auth/network-request-failed'),
    en: 'No internet. Check your connection',
    hi: 'इंटरनेट नहीं है। कनेक्शन जाँचें',
  },
  {
    cause: backendError(403, 'ACCOUNT_SUSPENDED'),
    en: 'Your account is on hold. You cannot use LocalJobs right now.',
    hi: 'आपका अकाउंट रोका गया है। अभी आप LocalJobs इस्तेमाल नहीं कर सकते।',
  },
  {
    cause: firebaseError('auth/captcha-check-failed'),
    en: 'Something went wrong. Please try again',
    hi: 'कुछ गड़बड़ हुई। दोबारा कोशिश करें',
  },
  {
    cause: new Error('anything unexpected'),
    en: 'Something went wrong. Please try again',
    hi: 'कुछ गड़बड़ हुई। दोबारा कोशिश करें',
  },
];

describe('auth error messages (plan §4 table)', () => {
  it.each(TABLE)('$en', ({ cause, en, hi }) => {
    const key = mapAuthError(cause);
    expect(authErrorMessage(key, 'en')).toBe(en);
    expect(authErrorMessage(key, 'hi')).toBe(hi);
  });
});

describe('mapAuthError', () => {
  it.each([
    ['auth/session-expired', 'codeExpired'],
    ['auth/invalid-verification-id', 'codeExpired'],
    ['auth/missing-verification-code', 'wrongCode'],
    ['auth/user-disabled', 'suspended'],
    ['auth/invalid-app-credential', 'generic'],
    ['auth/internal-error', 'generic'],
    ['auth/something-new', 'generic'],
  ])('Firebase %s → %s', (code, key) => {
    expect(mapAuthError(firebaseError(code))).toBe(key);
  });

  it.each([
    [backendError(403, 'ACCOUNT_SUSPENDED'), 'suspended'],
    [backendError(401, 'ACCOUNT_SUSPENDED'), 'suspended'],
    [backendError(429, 'RATE_LIMITED'), 'tooMany'],
    [backendError(429), 'tooMany'],
    [backendError(400, 'VALIDATION_ERROR'), 'validation'],
    [backendError(400, 'PHONE_NOT_SUPPORTED'), 'phoneNotSupported'],
    [backendError(500, 'INTERNAL'), 'generic'],
    [backendError(404, 'NOT_FOUND'), 'generic'],
  ])('backend %#', (err, key) => {
    expect(mapAuthError(err)).toBe(key);
  });

  it('treats a request with no response as offline', () => {
    const err = Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK', request: {} });
    expect(mapAuthError(err)).toBe('offline');
  });

  it('passes flow errors through', () => {
    expect(mapAuthError(new AuthFlowError('notAdmin'))).toBe('notAdmin');
  });

  it('never returns raw text', () => {
    const err = backendError(500, 'INTERNAL');
    expect(authErrorMessage(mapAuthError(err), 'en')).not.toContain('server text');
  });

  it('gives analytics a short code, not a message', () => {
    expect(authErrorCode(firebaseError('auth/too-many-requests'))).toBe('auth/too-many-requests');
    expect(authErrorCode(backendError(403, 'ACCOUNT_SUSPENDED'))).toBe('ACCOUNT_SUSPENDED');
    expect(authErrorCode(backendError(502))).toBe('http_502');
    expect(authErrorCode('weird')).toBe('unknown');
  });
});

describe('removed accounts (A-16)', () => {
  it('says the account was removed, not suspended', () => {
    const key = mapAuthError(Object.assign(new Error('HTTP 403'), { isAxiosError: true, response: { status: 403, data: { code: 'ACCOUNT_DELETED' } } }));
    expect(key).toBe('removed');
    expect(authErrorMessage(key, 'en')).toBe('This account was removed. If you think this is a mistake, contact us.');
    expect(authErrorMessage(key, 'hi')).toContain('हटा दिया गया');
  });
});

describe('#18: a number that is not an Indian mobile', () => {
  it('says so plainly in both languages', () => {
    const key = mapAuthError(backendError(400, 'PHONE_NOT_SUPPORTED'));
    expect(authErrorMessage(key, 'en')).toBe('Only Indian mobile numbers (+91) can sign in. Use a mobile number that starts with 6, 7, 8 or 9.');
    expect(authErrorMessage(key, 'hi')).toBe('सिर्फ़ भारत के मोबाइल नंबर (+91) से लॉगिन हो सकता है। 6, 7, 8 या 9 से शुरू होने वाला नंबर डालें।');
  });
});
