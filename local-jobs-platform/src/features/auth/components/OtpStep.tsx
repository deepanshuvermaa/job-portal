import React, { useEffect } from 'react';
import { LogIn, Pencil, RotateCcw } from 'lucide-react';
import { Button } from '../../../shared/ui';
import type { OtpFlow } from '../hooks/useOtpFlow';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useWebOtp } from '../hooks/useWebOtp';
import { formatMobile } from '../phone';
import { fillTemplate, fillText, formatSeconds, useAuthStrings } from '../strings';
import { StickyActions } from './AuthLayout';
import { OtpInput } from './OtpInput';
import { AuthAlert, TEXT_ACTION_CLASS } from './ui';

const OTP_ID = 'auth-otp';
const ERROR_ID = 'auth-otp-error';

export const OtpStep: React.FC<{ flow: OtpFlow; onEdit?: () => void }> = ({ flow, onEdit }) => {
  const { s } = useAuthStrings();
  const keyboardInset = useKeyboardInset();
  const verifying = flow.status === 'verifying';
  const sending = flow.status === 'sending';
  const errorText = flow.error ? s.errors[flow.error] : null;

  useWebOtp(flow.step === 'otp', flow.changeCode);

  // After a wrong/expired/incomplete code the boxes are cleared or short: put the cursor
  // back on the first empty box (the input is disabled while verifying, which drops focus).
  useEffect(() => {
    if (flow.error && flow.status === 'idle') document.getElementById(OTP_ID)?.focus();
  }, [flow.error, flow.status]);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (verifying) return;
        if (flow.code.length < 6) {
          flow.markIncomplete();
          document.getElementById(OTP_ID)?.focus();
          return;
        }
        void flow.submitCode();
      }}
      className="flex flex-1 flex-col"
    >
      <div className="pt-4 lg:pt-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{s.otpTitle}</h1>
        <p className="mt-2 text-base text-gray-600">
          {fillTemplate(s.otpSentTo, {
            phone: (
              <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">
                +91 {formatMobile(flow.phone)}
              </span>
            ),
          })}
        </p>
        <Button
          type="button"
          variant="ghost"
          onClick={onEdit ?? flow.editNumber}
          aria-label={s.editNumberLabel}
          className={`-ml-2 mt-1 ${TEXT_ACTION_CLASS}`}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          {s.edit}
        </Button>
      </div>

      <div className="mt-6">
        <OtpInput
          id={OTP_ID}
          label={s.otpLabel}
          value={flow.code}
          onChange={flow.changeCode}
          invalid={!!errorText}
          describedBy={errorText ? ERROR_ID : undefined}
          disabled={verifying}
        />
        {errorText && <AuthAlert id={ERROR_ID}>{errorText}</AuthAlert>}
      </div>

      <div className="mt-4">
        {flow.secondsLeft > 0 ? (
          <p className="flex min-h-12 items-center text-base tabular-nums text-gray-600">
            {fillText(s.resendIn, { time: formatSeconds(flow.secondsLeft) })}
          </p>
        ) : (
          <Button
            type="button"
            variant="ghost"
            onClick={flow.resend}
            disabled={verifying}
            loading={sending}
            className={`-ml-2 ${TEXT_ACTION_CLASS}`}
          >
            {!sending && <RotateCcw className="h-4 w-4" aria-hidden="true" />}
            {sending ? s.sending : s.resend}
          </Button>
        )}
        {flow.showTrouble && <p className="mt-1 text-base text-gray-600">{s.trouble}</p>}
      </div>

      <StickyActions keyboardInset={keyboardInset}>
        <Button
          type="submit"
          size="xl"
          fullWidth
          loading={verifying}
        >
          {!verifying && <LogIn className="h-5 w-5" aria-hidden="true" />}
          {verifying ? s.verifying : s.verify}
        </Button>
      </StickyActions>
    </form>
  );
};
