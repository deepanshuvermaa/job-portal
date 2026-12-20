import React, { useState } from 'react';
import { Button, Input, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { EditJobFields, Job360Job } from '../job360.api';

interface Props {
  job: Job360Job;
  busy: boolean;
  onClose: () => void;
  onSave: (fields: EditJobFields, reason: string) => void;
}

const num = (text: string): number | null => (text.trim() === '' ? null : Number(text));

/** Correct wording, pay or contact fields. Only what changed is sent, and a reason is always needed. */
export const EditJobDialog: React.FC<Props> = ({ job, busy, onClose, onSave }) => {
  const { t } = useI18n();
  const [form, setForm] = useState({
    title: job.title,
    description: job.description,
    salary_min: job.salary_min?.toString() ?? '',
    salary_max: job.salary_max?.toString() ?? '',
    contact_phone: job.contact_phone ?? '',
    contact_email: job.contact_email ?? '',
    contact_person: job.contact_person ?? '',
  });
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) {
      setError(t('adminJob360.reasonRequired'));
      document.getElementById('edit-job-reason')?.focus();
      return;
    }
    const fields: EditJobFields = {};
    if (form.title.trim() !== job.title) fields.title = form.title.trim();
    if (form.description.trim() !== job.description) fields.description = form.description.trim();
    if (num(form.salary_min) !== job.salary_min) fields.salary_min = num(form.salary_min);
    if (num(form.salary_max) !== job.salary_max) fields.salary_max = num(form.salary_max);
    if (form.contact_phone.trim() !== (job.contact_phone ?? '')) fields.contact_phone = form.contact_phone.trim() || null;
    if (form.contact_email.trim() !== (job.contact_email ?? '')) fields.contact_email = form.contact_email.trim() || null;
    if (form.contact_person.trim() !== (job.contact_person ?? '')) fields.contact_person = form.contact_person.trim() || null;
    if (Object.keys(fields).length === 0) {
      setError(t('adminJob360.nothingChanged'));
      return;
    }
    onSave(fields, reason.trim());
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('adminJob360.editTitle')}
      description={t('adminJob360.editHint')}
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('adminQueues.cancel')}</Button>
          <Button type="submit" form="edit-job-form" loading={busy}>{t('adminJob360.saveEdit')}</Button>
        </div>
      }
    >
      <form id="edit-job-form" onSubmit={submit} noValidate className="space-y-3">
        <Input label={t('adminJob360.fieldTitle')} value={form.title} maxLength={150} onChange={set('title')} />
        <Textarea label={t('adminJob360.fieldDescription')} value={form.description} maxLength={5000} rows={4} onChange={set('description')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('adminJob360.fieldSalaryMin')} type="number" inputMode="numeric" value={form.salary_min} onChange={set('salary_min')} />
          <Input label={t('adminJob360.fieldSalaryMax')} type="number" inputMode="numeric" value={form.salary_max} onChange={set('salary_max')} />
        </div>
        <Input label={t('adminJob360.fieldContactPhone')} type="tel" inputMode="numeric" value={form.contact_phone} onChange={set('contact_phone')} />
        <Input label={t('adminJob360.fieldContactEmail')} type="email" value={form.contact_email} onChange={set('contact_email')} />
        <Input label={t('adminJob360.fieldContactPerson')} value={form.contact_person} maxLength={100} onChange={set('contact_person')} />
        <Textarea
          id="edit-job-reason"
          label={t('adminJob360.fieldReason')}
          value={reason}
          maxLength={500}
          rows={2}
          onChange={(e) => { setReason(e.target.value); setError(''); }}
          error={error || undefined}
        />
      </form>
    </Modal>
  );
};
