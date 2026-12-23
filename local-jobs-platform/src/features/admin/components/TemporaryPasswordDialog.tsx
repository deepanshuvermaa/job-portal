import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, KeyRound } from 'lucide-react';
import { Button, Input, Modal } from '../../../shared/ui';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import { passwordProblem } from '../../../shared/lib/password';
import { usePeopleActions } from '../people.api';
import { readablePassword } from '../password';

/**
 * Sets a temporary password for someone who cannot get an OTP. It ends their sessions; they choose their own at the
 * next sign-in, and it stops working after 7 days. Shown once here so the admin can read it out or send it.
 */
export const TemporaryPasswordDialog: React.FC<{ userId: string; phone: string; onClose: () => void }> = ({ userId, phone, onClose }) => {
  const { t } = useI18n();
  const people = usePeopleActions();
  const [password, setPassword] = useState(() => readablePassword());
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const problem = passwordProblem(password, phone);
    if (problem) return setError(t(problem === 'short' ? 'adminPostJob.errPasswordShort' : 'adminPostJob.errPasswordPhone'));
    people.setPassword.mutate({ userId, password }, { onSuccess: () => setSaved(true), onError: (e) => setError(apiErrorMessage(e, t)) });
  };
  const copy = () => navigator.clipboard.writeText(password).then(() => toast.success(t('adminPostJob.copied')), () => toast.error(t('adminPostJob.copyFailed')));

  return (
    <Modal
      open
      onClose={onClose}
      title={t('adminPeople.passwordTitle')}
      description={t(saved ? 'adminPeople.passwordSaved' : 'adminPeople.passwordBody')}
      size="sm"
      dismissible={!people.setPassword.isPending}
      footer={
        saved ? (
          <Button fullWidth onClick={onClose}>{t('adminPeople.done')}</Button>
        ) : (
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose}>{t('ui.cancel')}</Button>
            <Button type="submit" form="temp-password-form" loading={people.setPassword.isPending}>{t('adminPeople.passwordSet')}</Button>
          </div>
        )
      }
    >
      {saved ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-gray-100 px-4 py-3 font-mono text-xl font-semibold tracking-wide text-gray-900">{password}</p>
          <Button variant="outline" onClick={copy} icon={<Copy className="h-4 w-4" aria-hidden="true" />}>{t('adminPostJob.copy')}</Button>
        </div>
      ) : (
        <form id="temp-password-form" onSubmit={submit} noValidate className="space-y-3">
          <Input id="temp-password" label={t('adminPostJob.password')} value={password} autoComplete="off" onChange={(e) => { setPassword(e.target.value); setError(''); }} error={error || undefined} />
          <Button type="button" variant="outline" size="sm" onClick={() => setPassword(readablePassword())} icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}>
            {t('adminPostJob.generate')}
          </Button>
        </form>
      )}
    </Modal>
  );
};
