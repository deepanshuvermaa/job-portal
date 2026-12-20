import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Input, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useDeleteUser } from '../api';

export interface DeleteTarget {
  userId: string;
  name: string;
}

const CONFIRM_WORD = 'DELETE';

/** Removing an account (a soft delete on the server) needs the admin to type DELETE first. */
export const DeleteUserDialog: React.FC<{ target: DeleteTarget | null; onClose: () => void }> = ({ target, onClose }) => {
  const { t } = useI18n();
  const remove = useDeleteUser();
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const close = () => {
    setTyped('');
    setReason('');
    setError('');
    remove.reset();
    onClose();
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!target) return;
    if (typed.trim().toUpperCase() !== CONFIRM_WORD) {
      setError(t('adminDashboard.deleteTypeRequired'));
      document.getElementById('delete-user-confirm')?.focus();
      return;
    }
    remove.mutate(
      { userId: target.userId, reason: reason.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(t('adminDashboard.deleted'));
          close();
        },
        onError: (e) => setError(apiErrorMessage(e, t)),
      }
    );
  };

  return (
    <Modal
      open={target !== null}
      onClose={close}
      title={t('adminDashboard.deleteTitle', { name: target?.name ?? '' })}
      description={t('adminDashboard.deleteBody')}
      size="sm"
      dismissible={!remove.isPending}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={close} disabled={remove.isPending}>{t('ui.cancel')}</Button>
          <Button type="submit" form="delete-user-form" variant="danger" loading={remove.isPending}>{t('adminDashboard.deleteConfirm')}</Button>
        </div>
      }
    >
      <form id="delete-user-form" onSubmit={submit} noValidate className="space-y-3">
        <Input
          id="delete-user-confirm"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          label={t('adminDashboard.deleteTypeLabel')}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          error={error || undefined}
          required
        />
        <Textarea label={t('adminDashboard.deleteReasonLabel')} value={reason} maxLength={500} rows={2} onChange={(e) => setReason(e.target.value)} />
      </form>
    </Modal>
  );
};
