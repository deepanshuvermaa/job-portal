import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Lock, MessageSquareText, Search, Users } from 'lucide-react';
import { Button, Chip } from '../../../shared/ui';
import type { OtpFlow } from '../hooks/useOtpFlow';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { isValidMobile, mobileIsInvalid } from '../phone';
import type { Intent } from '../redirect';
import { fillTemplate, useAuthStrings } from '../strings';
import { StickyActions } from './AuthLayout';
import { PhoneField } from './PhoneField';
import { AuthAlert, TEXT_ACTION_CLASS } from './ui';

interface PhoneStepProps {
  flow: OtpFlow;
  title: string;
  subtitle: string;
  /** Account-level notice above the form (e.g. `?reason=suspended`); it comes with a link to /contact. */
  notice?: string | null;
  /** Intent chips; omit to hide them (intent already known, or admin). */
  intent?: { value: Intent | null; onChange: (next: Intent | null) => void };
  /** Trust line, consent footer and WhatsApp opt-in; omit for admin. */
  consent?: { whatsappOptIn: boolean; onWhatsappChange: (checked: boolean) => void };
  /** First interaction with the form; used to start downloading the Firebase SDK. */
  onEngage?: () => void;
  /** Switches to signing in with a password; omit to hide the link (admin accounts use an OTP only). */
  onUsePassword?: () => void;
}

const INTENTS: { value: Intent; icon: React.ReactNode }[] = [
  { value: 'worker', icon: <Search className="h-5 w-5 flex-none" aria-hidden="true" /> },
  { value: 'employer', icon: <Users className="h-5 w-5 flex-none" aria-hidden="true" /> },
];

const linkClass = 'font-medium text-primary-700 underline underline-offset-2';
const PHONE_ID = 'auth-phone';

export const PhoneStep: React.FC<PhoneStepProps> = ({ flow, title, subtitle, notice, intent, consent, onEngage, onUsePassword }) => {
  const { s } = useAuthStrings();
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const keyboardInset = useKeyboardInset();
  const sending = flow.status === 'sending';
  const valid = isValidMobile(flow.phone);

  const formatError = submitted ? !valid : mobileIsInvalid(flow.phone, touched);
  const errorKey = flow.error ?? (formatError ? 'invalidPhone' : null);
  // A held or removed account cannot fix itself here: point to a person instead of a dead end.
  const supportLink = !!notice || errorKey === 'suspended' || errorKey === 'removed';

  // The button is never disabled (an unexplained grey button confuses people); a bad
  // number gets the inline error and the field gets focus instead.
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setTouched(true);
    if (!valid) {
      setSubmitted(true);
      document.getElementById(PHONE_ID)?.focus();
      return;
    }
    void flow.sendCode();
  };

  return (
    <form noValidate onSubmit={handleSubmit} onFocusCapture={onEngage} className="flex flex-1 flex-col">
      <div className="pt-4 lg:pt-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{title}</h1>
        <p className="mt-2 text-base text-gray-600">{subtitle}</p>
      </div>

      {notice && <AuthAlert banner>{notice}</AuthAlert>}
      {supportLink && (
        <p className="mt-3 text-base">
          <Link to="/contact" className={linkClass}>
            {s.contactUs}
          </Link>
        </p>
      )}

      {intent && (
        <fieldset className="mt-6">
          <legend className="text-base text-gray-600">{s.intentLegend}</legend>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {INTENTS.map(({ value, icon }) => (
              <Chip
                key={value}
                icon={icon}
                selected={intent.value === value}
                onToggle={() => intent.onChange(intent.value === value ? null : value)}
                className="min-h-[72px] flex-col gap-1 rounded-xl px-2 py-3"
              >
                {value === 'worker' ? s.intentWorker : s.intentEmployer}
              </Chip>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-6">
        <PhoneField
          id={PHONE_ID}
          label={s.phoneLabel}
          placeholder={s.phonePlaceholder}
          value={flow.phone}
          onChange={(digits) => {
            if (digits.length < 10) setTouched(false);
            setSubmitted(false);
            flow.setPhone(digits);
          }}
          onBlur={() => setTouched(true)}
          error={errorKey ? s.errors[errorKey] : null}
          autoFocus={flow.visitedOtp}
        />
        {flow.showTrouble && <p className="mt-2 text-base text-gray-600">{s.trouble}</p>}
        {onUsePassword && (
          <Button type="button" variant="ghost" onClick={onUsePassword} className={`-ml-2 mt-1 ${TEXT_ACTION_CLASS}`}>
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            {s.usePassword}
          </Button>
        )}
      </div>

      {consent && (
        <>
          <p className="mt-5 flex items-start gap-2 text-base text-gray-700">
            <Lock className="mt-0.5 h-5 w-5 flex-none text-green-700" aria-hidden="true" />
            <span>{s.trustLine}</span>
          </p>
          <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3 text-base text-gray-800">
            <input
              type="checkbox"
              name="whatsapp_opt_in"
              checked={consent.whatsappOptIn}
              onChange={(e) => consent.onWhatsappChange(e.target.checked)}
              className="h-6 w-6 flex-none rounded border-gray-300 accent-primary-600"
            />
            <span>{s.whatsappOptIn}</span>
          </label>
        </>
      )}

      <StickyActions keyboardInset={keyboardInset}>
        <Button type="submit" size="xl" fullWidth loading={sending}>
          {!sending && <MessageSquareText className="h-5 w-5" aria-hidden="true" />}
          {sending ? s.sending : s.getOtp}
        </Button>
        {consent && (
          <p className="mt-3 text-base leading-relaxed text-gray-600">
            {fillTemplate(s.consent, {
              terms: (
                <Link to="/terms" className={linkClass}>
                  {s.terms}
                </Link>
              ),
              privacy: (
                <Link to="/privacy" className={linkClass}>
                  {s.privacy}
                </Link>
              ),
            })}
          </p>
        )}
      </StickyActions>
    </form>
  );
};
