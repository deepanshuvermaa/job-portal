import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CalendarCheck, Phone, User, Video } from 'lucide-react';
import { Button, Chip, ErrorState, Input, Modal, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { getApiErrorCode } from '../../../shared/lib/apiError';
import { useBillingStatus } from '../../payments/billingStatus';
import { useScheduleInterview, type InterviewType } from '../api';
import { localToday, maxScheduleDate, validateSchedule, type ScheduleErrors, type ScheduleForm } from './scheduleForm';

export interface InterviewSchedulerProps {
  open: boolean;
  applicationId: string;
  workerName: string;
  jobTitle: string;
  onClose: () => void;
  /** The employer already unlocked this worker, so booking costs nothing. */
  prepaid?: boolean;
}

const TYPES: { value: InterviewType; key: string; icon: React.ReactNode }[] = [
  { value: 'in-person', key: 'interviews.typeInPerson', icon: <User className="h-4 w-4" aria-hidden="true" /> },
  { value: 'call', key: 'interviews.typeCall', icon: <Phone className="h-4 w-4" aria-hidden="true" /> },
  { value: 'video', key: 'interviews.typeVideo', icon: <Video className="h-4 w-4" aria-hidden="true" /> },
];
const DURATIONS = [30, 45, 60];

const EMPTY: ScheduleForm = { type: 'in-person', date: '', time: '', duration: 30, location: '', notes: '' };

export const InterviewScheduler: React.FC<InterviewSchedulerProps> = ({ open, applicationId, workerName, jobTitle, onClose, prepaid = false }) => {
  const { t } = useI18n();
  const schedule = useScheduleInterview();
  const { employerPays, employerFree } = useBillingStatus();
  const [form, setForm] = useState<ScheduleForm>(EMPTY);
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const set = <K extends keyof ScheduleForm>(key: K, value: ScheduleForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const outOfCredits = !employerFree && schedule.isError && getApiErrorCode(schedule.error) === 'INSUFFICIENT_CREDITS';

  const close = () => {
    setForm(EMPTY);
    setErrors({});
    schedule.reset();
    onClose();
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = validateSchedule(form);
    setErrors(found);
    const firstInvalid = (['date', 'time', 'location'] as const).find((field) => found[field]);
    if (firstInvalid) {
      document.getElementById(`interview-${firstInvalid}`)?.focus();
      return;
    }
    schedule.mutate(
      {
        application_id: applicationId,
        interview_type: form.type,
        scheduled_at: new Date(`${form.date}T${form.time}`).toISOString(),
        duration_minutes: form.duration,
        location: form.type === 'in-person' ? form.location.trim() : undefined,
        notes: form.notes.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success(t('interviews.scheduled'));
          close();
        },
      }
    );
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('interviews.scheduleTitle')}
      description={t('interviews.scheduleFor', { worker: workerName, job: jobTitle })}
      dismissible={!schedule.isPending}
      footer={
        <Button
          type="submit"
          form="schedule-interview"
          size="xl"
          fullWidth
          loading={schedule.isPending}
          icon={<CalendarCheck className="h-5 w-5" aria-hidden="true" />}
        >
          {t('interviews.submit')}
        </Button>
      }
    >
      <form id="schedule-interview" onSubmit={submit} noValidate className="space-y-5">
        {/* Nothing about cost until the billing status is known (m1). */}
        {employerFree ? (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-base text-green-900">{t('interviews.freeLaunch')}</p>
        ) : employerPays && prepaid ? (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-base text-green-900">{t('interviews.creditFree')}</p>
        ) : employerPays ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-base text-amber-900">{t('interviews.creditNotice')}</p>
        ) : null}
        <fieldset>
          <legend className="text-base font-semibold text-gray-700 mb-2">{t('interviews.type')}</legend>
          <div className="flex flex-wrap gap-2">
            {TYPES.map((type) => (
              <Chip key={type.value} selected={form.type === type.value} onToggle={() => set('type', type.value)} icon={type.icon}>
                {t(type.key)}
              </Chip>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Input id="interview-date" type="date" label={t('interviews.date')} min={localToday()} max={maxScheduleDate()} value={form.date} onChange={(e) => set('date', e.target.value)} error={errors.date && t(errors.date)} required />
          <Input id="interview-time" type="time" label={t('interviews.time')} value={form.time} onChange={(e) => set('time', e.target.value)} error={errors.time && t(errors.time)} required />
        </div>
        <fieldset>
          <legend className="text-base font-semibold text-gray-700 mb-2">{t('interviews.duration')}</legend>
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((minutes) => (
              <Chip key={minutes} selected={form.duration === minutes} onToggle={() => set('duration', minutes)}>
                {t('interviews.minutes', { count: minutes })}
              </Chip>
            ))}
          </div>
        </fieldset>
        {form.type === 'in-person' && (
          <Input id="interview-location" label={t('interviews.location')} helperText={t('interviews.locationHint')} value={form.location} onChange={(e) => set('location', e.target.value)} error={errors.location && t(errors.location)} required />
        )}
        <Textarea label={t('interviews.notes')} helperText={t('interviews.notesHint')} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        {outOfCredits && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
            <p className="text-base font-semibold text-red-800">{t('interviews.noCredits')}</p>
            <Link to="/employer/pricing" className="mt-2 inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">
              {t('interviews.buyCredits')}
            </Link>
          </div>
        )}
        {schedule.isError && !outOfCredits && <ErrorState compact error={schedule.error} />}
      </form>
    </Modal>
  );
};
