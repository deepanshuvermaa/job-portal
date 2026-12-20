import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Building2, CalendarPlus, Check, Clock, MapPin, MessageSquare, X } from 'lucide-react';
import { Button, Card, Chip, Modal, StatusBadge, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { formatDate, formatTime } from '../../../shared/lib/format';
import { useRespondToInterview, type Interview, type InterviewResponse } from '../api';
import { buildInterviewIcs, icsHref } from '../ics';

const REASONS = ['anotherDay', 'morning', 'evening', 'afterNoon'] as const;
const RESPONSE_KEY: Record<Exclude<InterviewResponse, 'pending'>, string> = {
  accepted: 'interviews.youAccepted',
  declined: 'interviews.youDeclined',
  reschedule_requested: 'interviews.youAskedReschedule',
};

const RescheduleSheet: React.FC<{ open: boolean; busy: boolean; onClose: () => void; onSend: (note: string) => void }> = ({ open, busy, onClose, onSend }) => {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const toggle = (reason: string, on: boolean) => setPicked((list) => (on ? [...list, reason] : list.filter((r) => r !== reason)));
  const send = () => {
    if (picked.length === 0) return setError(true);
    onSend(picked.map((reason) => t(`interviews.reason_${reason}`)).join(', '));
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('interviews.rescheduleTitle')}
      description={t('interviews.rescheduleWhy')}
      footer={<Button size="xl" fullWidth loading={busy} onClick={send}>{t('interviews.rescheduleSend')}</Button>}
    >
      <div className="flex flex-wrap gap-2">
        {REASONS.map((reason) => (
          <Chip key={reason} selected={picked.includes(reason)} onToggle={(on) => toggle(reason, on)}>
            {t(`interviews.reason_${reason}`)}
          </Chip>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-base font-medium text-red-700">{t('interviews.errReason')}</p>}
    </Modal>
  );
};

/** An interview as the invited worker sees it: when and where, three plain answers, and a calendar link. */
export const WorkerInterviewCard: React.FC<{ interview: Interview }> = ({ interview }) => {
  const { t, lang } = useI18n();
  const respond = useRespondToInterview();
  const confirmAction = useConfirm();
  const [asking, setAsking] = useState(false);
  const [now] = useState(() => Date.now());
  const open = interview.status === 'scheduled' && new Date(interview.scheduled_at).getTime() > now;
  const title = interview.job?.title ?? t('interviews.interview');
  const ics = buildInterviewIcs(interview, t('interviews.calendarTitle', { job: title }));

  const send = (response: Exclude<InterviewResponse, 'pending'>, note?: string) =>
    respond.mutate(
      { id: interview.id, response, note },
      {
        onSuccess: () => {
          setAsking(false);
          toast.success(t('interviews.responseSaved'));
        },
        onError: (error) => toast.error(apiErrorMessage(error, t)),
      }
    );

  const askDecline = async () => {
    const ok = await confirmAction({
      title: t('interviews.confirmDeclineTitle'),
      message: t('interviews.confirmDeclineBody'),
      confirmLabel: t('interviews.decline'),
      tone: 'danger',
    });
    if (ok) send('declined');
  };

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
        <StatusBadge kind="interview" status={interview.status} size="sm" />
      </div>
      {interview.employer?.business_name && (
        <p className="mt-1 flex items-center gap-2 text-base text-gray-800"><Building2 className="h-4 w-4" aria-hidden="true" />{interview.employer.business_name}</p>
      )}
      <ul className="mt-2 space-y-1 text-base text-gray-800">
        <li className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" aria-hidden="true" />{formatDate(interview.scheduled_at, lang)}, {formatTime(interview.scheduled_at, lang)}</li>
        {interview.location && <li className="flex items-center gap-2"><MapPin className="h-4 w-4" aria-hidden="true" />{interview.location}</li>}
      </ul>
      {interview.worker_response !== 'pending' && (
        <p className="mt-3 rounded-lg bg-gray-50 p-3 text-base font-medium text-gray-900">{t(RESPONSE_KEY[interview.worker_response])}</p>
      )}
      {open && (
        <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
          <Button size="xl" fullWidth loading={respond.isPending && respond.variables?.response === 'accepted'} onClick={() => send('accepted')} icon={<Check className="h-5 w-5" aria-hidden="true" />}>
            {t('interviews.accept')}
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="outline" fullWidth onClick={() => setAsking(true)} icon={<MessageSquare className="h-5 w-5" aria-hidden="true" />}>
              {t('interviews.askReschedule')}
            </Button>
            <Button variant="ghost" fullWidth loading={respond.isPending && respond.variables?.response === 'declined'} onClick={askDecline} icon={<X className="h-5 w-5" aria-hidden="true" />}>
              {t('interviews.decline')}
            </Button>
          </div>
        </div>
      )}
      {interview.status === 'scheduled' && (
        <a
          href={icsHref(ics)}
          download={`interview-${interview.id}.ics`}
          className="mt-2 inline-flex min-h-[44px] items-center gap-2 text-base font-semibold text-primary-700 underline"
        >
          <CalendarPlus className="h-5 w-5" aria-hidden="true" />
          {t('interviews.addToCalendar')}
        </a>
      )}
      <RescheduleSheet open={asking} busy={respond.isPending} onClose={() => setAsking(false)} onSend={(note) => send('reschedule_requested', note)} />
    </Card>
  );
};
