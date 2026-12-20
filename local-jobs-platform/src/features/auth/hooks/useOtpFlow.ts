import { useRef, useState } from 'react';
import {
  confirmOtp,
  getFreshIdToken,
  resetOtpSession,
  sendOtp,
  signOutFirebase,
} from '../../../services/firebase-auth';
import { track } from '../analytics';
import { AuthFlowError, authErrorCode, mapAuthError } from '../errors';
import { isValidMobile, normalizeMobileInput } from '../phone';
import type { AuthErrorKey } from '../strings';
import { useCountdown } from './useCountdown';

export const RECAPTCHA_HOST_ID = 'recaptcha-container';
export const RESEND_SECONDS = 30;
/** After this many failed sends, suggest trying later / contacting support. */
export const TROUBLE_AFTER_FAILED_SENDS = 2;

/** Errors about the number/account rather than the code: shown back on the phone step. */
const PHONE_LEVEL_ERRORS: ReadonlySet<AuthErrorKey> = new Set<AuthErrorKey>([
  'notAdmin',
  'suspended',
  'removed',
  'sessionLost',
  'invalidPhone',
]);

export type OtpStep = 'phone' | 'otp';
export type OtpStatus = 'idle' | 'sending' | 'verifying';

interface Options {
  initialPhone?: string;
  /** Firebase SMS language ('hi' | 'en'). */
  languageCode: string;
  /** Called with a fresh Firebase ID token once the code is confirmed. Throw to show an error. */
  onVerified: (idToken: string, phone: string) => Promise<void>;
  /** Analytics label, e.g. 'user' | 'admin'. */
  source: string;
  /** After the first successful send (not resends), e.g. to add a history entry. */
  onCodeSent?: () => void;
}

/**
 * Phone → OTP state machine shared by user and admin login.
 * Sending always recreates the reCAPTCHA verifier (see services/firebase-auth.ts).
 */
export function useOtpFlow({ initialPhone = '', languageCode, onVerified, source, onCodeSent }: Options) {
  const [step, setStep] = useState<OtpStep>('phone');
  const [phone, setPhoneState] = useState(() => normalizeMobileInput(initialPhone));
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<OtpStatus>('idle');
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [sendFailures, setSendFailures] = useState(0);
  const [visitedOtp, setVisitedOtp] = useState(false);
  const countdown = useCountdown();

  // Firebase already accepted the code; a retry (e.g. backend was offline) only needs a fresh token.
  const firebaseVerified = useRef(false);
  const busy = useRef(false);

  const setPhone = (digits: string) => {
    setPhoneState(digits);
    setError(null);
  };

  const send = async (isResend: boolean) => {
    if (busy.current) return;
    if (!isValidMobile(phone)) {
      setError('invalidPhone');
      return;
    }
    busy.current = true;
    setStatus('sending');
    setError(null);
    track('otp_requested', { resend: isResend, source });
    try {
      await sendOtp(phone, RECAPTCHA_HOST_ID, languageCode);
      firebaseVerified.current = false;
      setCode('');
      setStep('otp');
      setVisitedOtp(true);
      countdown.start(RESEND_SECONDS);
      if (!isResend) onCodeSent?.();
    } catch (err) {
      track('otp_send_failed', { code: authErrorCode(err), resend: isResend, source });
      setSendFailures((n) => n + 1);
      setError(mapAuthError(err));
    } finally {
      busy.current = false;
      setStatus('idle');
    }
  };

  const backToPhone = () => {
    firebaseVerified.current = false;
    resetOtpSession();
    setCode('');
    setStep('phone');
  };

  const verify = async (value: string) => {
    if (busy.current || !/^\d{6}$/.test(value)) return;
    busy.current = true;
    setStatus('verifying');
    setError(null);
    try {
      let idToken: string;
      if (firebaseVerified.current) {
        const fresh = await getFreshIdToken();
        if (!fresh) throw new AuthFlowError('sessionLost');
        idToken = fresh;
      } else {
        idToken = await confirmOtp(value);
        firebaseVerified.current = true;
        track('otp_verified', { source });
      }
      await onVerified(idToken, phone);
    } catch (err) {
      const key = mapAuthError(err);
      setError(key);
      if (PHONE_LEVEL_ERRORS.has(key)) {
        if (firebaseVerified.current) void signOutFirebase();
        backToPhone();
      } else if (!firebaseVerified.current) {
        setCode('');
        if (key === 'codeExpired') countdown.reset();
      }
    } finally {
      busy.current = false;
      setStatus('idle');
    }
  };

  /** Typing/pasting/autofill into the code field; submits on the 6th digit. */
  const changeCode = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (error) setError(null);
    if (digits.length === 6) void verify(digits);
  };

  const editNumber = () => {
    setError(null);
    backToPhone();
  };

  return {
    step,
    phone,
    setPhone,
    code,
    changeCode,
    status,
    error,
    showTrouble: sendFailures >= TROUBLE_AFTER_FAILED_SENDS,
    /** True once the OTP step was shown; used to refocus the number after "Edit". */
    visitedOtp,
    secondsLeft: countdown.secondsLeft,
    sendCode: () => send(false),
    resend: () => {
      if (countdown.secondsLeft > 0) return;
      void send(true);
    },
    submitCode: () => verify(code),
    /** Continue pressed with fewer than 6 digits. */
    markIncomplete: () => setError('codeIncomplete'),
    editNumber,
  };
}

export type OtpFlow = ReturnType<typeof useOtpFlow>;
