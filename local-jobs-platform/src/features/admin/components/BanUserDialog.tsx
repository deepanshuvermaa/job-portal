import React, { useState } from 'react';
import { Button, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';

interface Props {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void;
}

/** Banning is the confirmation step, so it also takes the optional reason the audit log keeps. */
export const BanUserDialog: React.FC<Props> = ({ open, busy, onClose, onConfirm }) => {
  const { t } = useI18n();
  const [reason, setReason] = useState('');

  const close = () => {
    setReason('');
    onClose();
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    onConfirm(reason.trim() || undefined);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('adminUser.confirmBanTitle')}
      description={t('adminUser.confirmBanBody')}
      size="sm"
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={close} disabled={busy}>{t('ui.cancel')}</Button>
          <Button type="submit" form="ban-user-form" variant="danger" loading={busy}>{t('adminUser.ban')}</Button>
        </div>
      }
    >
      <form id="ban-user-form" onSubmit={submit} noValidate>
        <Textarea
          label={t('adminUser.banReasonLabel')}
          helperText={t('adminUser.banReasonHint')}
          value={reason}
          maxLength={500}
          rows={2}
          onChange={(e) => setReason(e.target.value)}
        />
      </form>
    </Modal>
  );
};
