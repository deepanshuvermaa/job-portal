import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { Button, PasswordInput } from '../../../shared/ui';
import { passwordProblem } from '../../../shared/lib/password';
import { mapAuthError } from '../errors';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useAuthStrings, type AuthErrorKey } from '../strings';
import { StickyActions } from './AuthLayout';

const NEW_ID = 'auth-new-password';

interface ChoosePasswordStepProps {
  phone: string;
  /** The admin-set password just used, held in memory only: the new one must differ from it. */
  current: string;
  /** Saves the new password and starts the session; a rejection is shown here. */
  onChoose: (password: string) => Promise<void>;
}

/** After signing in with a password our team set: the person picks their own before anything else. */
export const ChoosePasswordStep: React.FC<ChoosePasswordStepProps> = ({ phone, current, onChoose }) => {
  const { s } = useAuthStrings();
  const keyboardInset = useKeyboardInset();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = passwordProblem(password, phone);
    const found: AuthErrorKey | null =
      problem === 'short' ? 'passwordShort' : problem === 'phone' ? 'passwordHasPhone' : password === current ? 'passwordSame' : null;
    if (found) {
      setError(found);
      document.getElementById(NEW_ID)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onChoose(password);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-1 flex-col">
      <div className="pt-4 lg:pt-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{s.chooseTitle}</h1>
        <p className="mt-2 text-base text-gray-600">{s.chooseSubtitle}</p>
      </div>
      <div className="mt-6">
        <PasswordInput
          id={NEW_ID}
          name="new-password"
          label={s.newPasswordLabel}
          toggleLabel={s.showPassword}
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          error={error ? s.errors[error] : undefined}
          helperText={s.passwordRules}
          className="h-14 rounded-xl text-lg"
        />
      </div>
      <StickyActions keyboardInset={keyboardInset}>
        <Button type="submit" size="xl" fullWidth loading={busy}>
          {!busy && <Check className="h-5 w-5" aria-hidden="true" />}
          {busy ? s.saving : s.saveAndContinue}
        </Button>
      </StickyActions>
    </form>
  );
};
