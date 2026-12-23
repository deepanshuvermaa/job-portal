import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, MessageSquareText } from 'lucide-react';
import { Button, PasswordInput } from '../../../shared/ui';
import { passwordLogin, type PasswordLoginResult } from '../api';
import { mapAuthError } from '../errors';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { isValidMobile, mobileIsInvalid } from '../phone';
import { useAuthStrings, type AuthErrorKey } from '../strings';
import { StickyActions } from './AuthLayout';
import { PhoneField } from './PhoneField';
import { TEXT_ACTION_CLASS } from './ui';

const PHONE_ID = 'auth-password-phone';
const PASSWORD_ID = 'auth-password';
const linkClass = 'font-medium text-primary-700 underline underline-offset-2';

interface PasswordStepProps {
  phone: string;
  onPhoneChange: (digits: string) => void;
  /** The server took the password. It is passed on in memory only, to swap an admin-set one straight away. */
  onSignedIn: (result: PasswordLoginResult, password: string) => void;
  onUseOtp: () => void;
}

/** Mobile number and password: the second way in, for people given a password by our team or who set their own. */
export const PasswordStep: React.FC<PasswordStepProps> = ({ phone, onPhoneChange, onSignedIn, onUseOtp }) => {
  const { s } = useAuthStrings();
  const keyboardInset = useKeyboardInset();
  const [password, setPassword] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [phoneSubmitted, setPhoneSubmitted] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [busy, setBusy] = useState(false);

  const phoneInvalid = phoneSubmitted ? !isValidMobile(phone) : mobileIsInvalid(phone, phoneTouched);
  // A held or removed account cannot fix itself here: point to a person instead of a dead end.
  const supportLink = error === 'suspended' || error === 'removed';

  // Like the OTP form, the button is never disabled: a missing value gets its message and the focus instead.
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!isValidMobile(phone)) {
      setPhoneSubmitted(true);
      document.getElementById(PHONE_ID)?.focus();
      return;
    }
    if (!password) {
      setError('passwordMissing');
      document.getElementById(PASSWORD_ID)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await passwordLogin(phone, password), password);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-1 flex-col">
      <div className="pt-4 lg:pt-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{s.passwordTitle}</h1>
        <p className="mt-2 text-base text-gray-600">{s.passwordSubtitle}</p>
      </div>

      <div className="mt-6">
        <PhoneField
          id={PHONE_ID}
          label={s.phoneLabel}
          placeholder={s.phonePlaceholder}
          value={phone}
          onChange={(digits) => {
            if (digits.length < 10) setPhoneTouched(false);
            setPhoneSubmitted(false);
            setError(null);
            onPhoneChange(digits);
          }}
          onBlur={() => setPhoneTouched(true)}
          error={phoneInvalid ? s.errors.invalidPhone : null}
        />
      </div>
      <div className="mt-5">
        <PasswordInput
          id={PASSWORD_ID}
          name="password"
          label={s.passwordLabel}
          toggleLabel={s.showPassword}
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          error={error ? s.errors[error] : undefined}
          className="h-14 rounded-xl text-lg"
        />
      </div>
      {supportLink && (
        <p className="mt-3 text-base">
          <Link to="/contact" className={linkClass}>
            {s.contactUs}
          </Link>
        </p>
      )}
      <p className="mt-4 text-base text-gray-600">{s.forgotPassword}</p>

      <StickyActions keyboardInset={keyboardInset}>
        <Button type="submit" size="xl" fullWidth loading={busy}>
          {!busy && <LogIn className="h-5 w-5" aria-hidden="true" />}
          {busy ? s.signingIn : s.signIn}
        </Button>
        <Button type="button" variant="ghost" fullWidth onClick={onUseOtp} className={`mt-2 ${TEXT_ACTION_CLASS}`}>
          <MessageSquareText className="h-5 w-5" aria-hidden="true" />
          {s.useOtp}
        </Button>
      </StickyActions>
    </form>
  );
};
