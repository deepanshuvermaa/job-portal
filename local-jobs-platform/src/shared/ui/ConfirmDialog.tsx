import React, { useRef } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { useI18n } from '../lib/i18n';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" focuses Cancel first, so a stray Enter never confirms a destructive action. */
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={message}
      size="sm"
      dismissible={!loading}
      initialFocusRef={tone === 'danger' ? cancelRef : confirmRef}
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <Button ref={cancelRef} variant="outline" onClick={onCancel} disabled={loading} fullWidth className="sm:w-auto">
            {cancelLabel ?? t('ui.cancel')}
          </Button>
          <Button
            ref={confirmRef}
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
            fullWidth
            className="sm:w-auto"
          >
            {confirmLabel ?? t('ui.confirm')}
          </Button>
        </div>
      }
    />
  );
};
