import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { KeyRound } from 'lucide-react';
import { Button, Card, ErrorState, PageHeader, PasswordInput, Skeleton } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage, getApiErrorCode } from '../../../shared/lib/apiError';
import { passwordProblem } from '../../../shared/lib/password';
import { useAuthStore } from '../../../store/authStore';
import { dashboardFor } from '../../auth/redirect';
import { usePasswordStatus, useSetPassword } from '../api';

const CURRENT_ID = 'password-current';
const NEW_ID = 'password-new';

interface Errors {
  current?: string;
  next?: string;
}

/** Set a first password or change it: a way in without waiting for an OTP. Admin accounts sign in with an OTP only. */
export const PasswordPage: React.FC = () => {
  const { t } = useI18n();
  const user = useAuthStore((s) => s.user);
  const status = usePasswordStatus();
  const save = useSetPassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const needsCurrent = status.data?.needs_current_password ?? false;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (save.isPending) return;
    const problem = passwordProblem(next, user?.phone);
    const found: Errors = {
      current: needsCurrent && !current ? 'accountPassword.errCurrentMissing' : undefined,
      next: problem === 'short' ? 'accountPassword.errShort' : problem === 'phone' ? 'accountPassword.errPhone' : undefined,
    };
    if (found.current || found.next) {
      setErrors(found);
      document.getElementById(found.current ? CURRENT_ID : NEW_ID)?.focus();
      return;
    }
    save.mutate(
      { current_password: needsCurrent ? current : undefined, new_password: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          toast.success(t('accountPassword.saved'));
        },
        onError: (error) => {
          const code = getApiErrorCode(error);
          if (code === 'WRONG_PASSWORD') setErrors({ current: 'accountPassword.errCurrentWrong' });
          else if (code === 'PASSWORD_LOCKED') setErrors({ current: 'accountPassword.errLocked' });
          else toast.error(apiErrorMessage(error, t));
        },
      }
    );
  };

  let body: React.ReactNode;
  if (user?.role === 'admin') {
    body = <p className="text-base text-gray-700">{t('accountPassword.adminNote')}</p>;
  } else if (status.isPending) {
    body = <Skeleton className="h-56 w-full" />;
  } else if (status.isError) {
    body = <ErrorState error={status.error} onRetry={() => status.refetch()} />;
  } else {
    body = (
      <form noValidate onSubmit={submit} className="space-y-5">
        <p className="text-base text-gray-700">{t(status.data.has_password ? 'accountPassword.introChange' : 'accountPassword.introNew')}</p>
        {/* Lets password managers file the password under the mobile number it signs in with. */}
        <input type="text" name="username" autoComplete="username" value={user?.phone ?? ''} readOnly hidden />
        {needsCurrent && (
          <PasswordInput
            id={CURRENT_ID}
            label={t('accountPassword.current')}
            toggleLabel={t('accountPassword.show')}
            autoComplete="current-password"
            value={current}
            onChange={(e) => {
              setCurrent(e.target.value);
              setErrors((found) => ({ ...found, current: undefined }));
            }}
            error={errors.current && t(errors.current)}
            helperText={t('accountPassword.currentHint')}
          />
        )}
        <PasswordInput
          id={NEW_ID}
          label={t('accountPassword.new')}
          toggleLabel={t('accountPassword.show')}
          autoComplete="new-password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value);
            setErrors((found) => ({ ...found, next: undefined }));
          }}
          error={errors.next && t(errors.next)}
          helperText={t('accountPassword.newHint')}
        />
        <Button type="submit" size="lg" fullWidth loading={save.isPending} icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}>
          {t('accountPassword.save')}
        </Button>
      </form>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('accountPassword.title')} backTo={user ? dashboardFor(user.role) : '/'} />
      <div className="mx-auto max-w-2xl px-4 py-4">
        <Card>{body}</Card>
      </div>
    </div>
  );
};
