import React, { useState } from 'react';
import { Button, Chip, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { RejectionReason } from '../api';
import type { Reason } from '../people.api';

const PRESETS: RejectionReason[] = ['policy_violation', 'looks_like_scam', 'asks_for_money', 'docs_unclear', 'details_mismatch', 'duplicate'];

interface Props {
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  /** Takes something away: a preset or a note must be given. Off for steps that need no excuse. */
  reasonRequired?: boolean;
  /** Extra controls above the reason, such as the refund tick. */
  children?: React.ReactNode;
  onClose: () => void;
  onConfirm: (reason: Reason) => void;
}

/** One dialog for every removal on User 360: the person affected reads the preset in their own language. */
export const ReasonDialog: React.FC<Props> = ({ title, description, confirmLabel, busy, reasonRequired = true, children, onClose, onConfirm }) => {
  const { t } = useI18n();
  const [code, setCode] = useState<RejectionReason | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (reasonRequired && !code && !note.trim()) {
      setError(t('adminPeople.reasonRequired'));
      document.getElementById('people-reason-note')?.focus();
      return;
    }
    onConfirm({ ...(code ? { code } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('ui.cancel')}</Button>
          <Button type="submit" form="people-reason-form" variant="danger" loading={busy}>{confirmLabel}</Button>
        </div>
      }
    >
      <form id="people-reason-form" onSubmit={submit} noValidate className="space-y-3">
        {children}
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('adminPeople.reasonPreset')}>
          {PRESETS.map((preset) => (
            <Chip key={preset} selected={code === preset} onToggle={() => { setCode(code === preset ? null : preset); setError(''); }}>
              {t(`rejectionReasons.${preset}`)}
            </Chip>
          ))}
        </div>
        <Textarea
          id="people-reason-note"
          label={t('adminPeople.reasonNote')}
          helperText={t('adminPeople.reasonHint')}
          value={note}
          maxLength={500}
          rows={2}
          onChange={(e) => { setNote(e.target.value); setError(''); }}
          error={error || undefined}
        />
      </form>
    </Modal>
  );
};
