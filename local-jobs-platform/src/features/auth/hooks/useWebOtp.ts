import { useEffect, useRef } from 'react';

interface OtpCredential extends Credential {
  code?: string;
}

/**
 * WebOTP (Android Chrome): reads the code from the SMS when the message format allows it.
 * `autocomplete="one-time-code"` covers the remaining cases. Silent when unsupported.
 */
export function useWebOtp(enabled: boolean, onCode: (code: string) => void) {
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const controller = new AbortController();
    const request = { otp: { transport: ['sms'] }, signal: controller.signal } as CredentialRequestOptions;
    navigator.credentials
      .get(request)
      .then((cred) => {
        const code = (cred as OtpCredential | null)?.code;
        if (code && /^\d{6}$/.test(code)) onCodeRef.current(code);
      })
      .catch(() => {
        // Aborted, timed out or not permitted.
      });
    return () => controller.abort();
  }, [enabled]);
}
