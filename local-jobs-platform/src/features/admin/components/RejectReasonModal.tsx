import React, { useState } from 'react';
import { Button, Chip, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { RejectionReason } from '../api';
import type { QueueName } from '../queues.api';

/** What the dialog asks for: a preset the person reads in their own language, and an optional note. */
export interface RejectChoice {
  code?: RejectionReason;
  note?: string;
}

/** `job_action` is any other admin action on a job, application, interview or invite that takes something away. */
export type RejectTarget = QueueName | 'live_job' | 'job_action';

const CODE_PRESETS: Record<Exclude<RejectTarget, 'reports'>, RejectionReason[]> = {
  employer_verification: ['docs_unclear', 'details_mismatch', 'looks_like_scam'],
  worker_id_check: ['docs_unclear', 'details_mismatch', 'duplicate'],
  flagged_jobs: ['asks_for_money', 'looks_like_scam', 'duplicate'],
  live_job: ['asks_for_money', 'looks_like_scam', 'policy_violation', 'duplicate'],
  job_action: ['policy_violation', 'duplicate', 'looks_like_scam', 'asks_for_money'],
};

/** A dismissed report has no person to tell, so its reason is free text with two shortcuts. */
const REPORT_PRESETS = ['reasonNoAction', 'reasonDuplicate'];

interface Props {
  target: RejectTarget;
  count: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: (choice: RejectChoice) => void;
  /** Wording for actions that are not a rejection; the defaults read "Why are you rejecting?". */
  title?: string;
  hint?: string;
  confirmLabel?: string;
}

/** Rejecting always needs a reason; chips cover the common ones so nobody has to type on a phone. */
export const RejectReasonModal: React.FC<Props> = ({ target, count, busy, onClose, onConfirm, title, hint, confirmLabel }) => {
  const { t } = useI18n();
  const [code, setCode] = useState<RejectionReason | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const isReport = target === 'reports';

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!code && !note.trim()) {
      setError(t('adminQueues.reasonRequired'));
      document.getElementById('reject-reason')?.focus();
      return;
    }
    onConfirm({ ...(code ? { code } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title ?? t(isReport ? 'adminQueues.rejectTitleReport' : 'adminQueues.rejectTitle')}
      description={isReport ? undefined : (hint ?? t('adminQueues.rejectHint'))}
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('adminQueues.cancel')}</Button>
          <Button type="submit" form="reject-form" variant="danger" loading={busy}>
            {confirmLabel ?? t(isReport ? 'adminQueues.confirmDismiss' : 'adminQueues.confirmReject', { count })}
          </Button>
        </div>
      }
    >
      <form id="reject-form" onSubmit={submit} noValidate className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('adminQueues.reasonLabel')}>
          {isReport
            ? REPORT_PRESETS.map((key) => {
                const text = t(`adminQueues.${key}`);
                return (
                  <Chip key={key} selected={note === text} onToggle={() => { setNote(text); setError(''); }}>
                    {text}
                  </Chip>
                );
              })
            : CODE_PRESETS[target].map((preset) => (
                <Chip key={preset} selected={code === preset} onToggle={() => { setCode(code === preset ? null : preset); setError(''); }}>
                  {t(`rejectionReasons.${preset}`)}
                </Chip>
              ))}
        </div>
        <Textarea
          id="reject-reason"
          label={t(isReport ? 'adminQueues.reasonLabel' : 'adminQueues.noteLabel')}
          placeholder={t(isReport ? 'adminQueues.reasonPlaceholder' : 'adminQueues.notePlaceholder')}
          value={note}
          maxLength={500}
          onChange={(e) => { setNote(e.target.value); setError(''); }}
          error={error || undefined}
          rows={2}
        />
      </form>
    </Modal>
  );
};
