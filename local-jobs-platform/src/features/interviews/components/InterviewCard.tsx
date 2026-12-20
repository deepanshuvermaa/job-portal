import React, { useState } from 'react';
import { AlertCircle, Calendar, CheckCircle, Clock, MapPin, Phone, User, Video, X } from 'lucide-react';
import { Button, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatTime } from '../../../shared/lib/format';
import { useUnlockedWorkerIds } from '../../unlocks/api';
import { UnlockContact } from '../../unlocks/components/UnlockContact';
import type { Interview } from '../api';

export type Outcome = 'completed' | 'cancelled' | 'no-show';

const RESPONSE_KEY = {
  pending: 'interviews.responsePending',
  accepted: 'interviews.responseAccepted',
  declined: 'interviews.responseDeclined',
  reschedule_requested: 'interviews.responseReschedule',
} as const;

const TYPE_ICON = { video: Video, call: Phone, 'in-person': User } as const;
const TYPE_KEY = { video: 'interviews.typeVideo', call: 'interviews.typeCall', 'in-person': 'interviews.typeInPerson' } as const;

export const InterviewCard: React.FC<{
  interview: Interview;
  busy: boolean;
  onOutcome?: (outcome: Outcome) => void;
}> = ({ interview, busy, onOutcome }) => {
  const { t, lang } = useI18n();
  const TypeIcon = TYPE_ICON[interview.interview_type] ?? User;
  // The time of the first render is accurate enough to decide whether the slot has started.
  const [now] = useState(() => Date.now());
  const slotStarted = new Date(interview.scheduled_at).getTime() <= now;
  // Booking unlocks the worker's number, so the employer can call from here instead of going back to Applicants.
  const unlocked = useUnlockedWorkerIds();
  const canCall = interview.status === 'scheduled' && Boolean(interview.worker_id) && unlocked.data?.has(interview.worker_id as string) === true;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-gray-900 truncate">{interview.worker?.full_name || t('interviews.candidate')}</h2>
          {interview.job?.title && <p className="text-base text-gray-700">{t('interviews.forJob', { job: interview.job.title })}</p>}
        </div>
        <StatusBadge kind="interview" status={interview.status} size="sm" />
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-base text-gray-700">
        <li className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4" aria-hidden="true" />{formatDate(interview.scheduled_at, lang)}</li>
        <li className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" aria-hidden="true" />{formatTime(interview.scheduled_at, lang)}</li>
        <li className="inline-flex items-center gap-1.5"><TypeIcon className="h-4 w-4" aria-hidden="true" />{t(TYPE_KEY[interview.interview_type] ?? TYPE_KEY['in-person'])}</li>
        {interview.location && <li className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden="true" />{interview.location}</li>}
      </ul>
      {interview.meeting_link && (
        <a href={interview.meeting_link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[44px] items-center font-medium text-primary-700 underline">
          {t('interviews.joinLink')}
        </a>
      )}
      {interview.status === 'scheduled' && (
        <p className="mt-3 rounded-lg bg-gray-50 p-3 text-base text-gray-900">
          <span className="font-semibold">{t(RESPONSE_KEY[interview.worker_response ?? 'pending'])}</span>
          {interview.reschedule_note && <span className="block text-gray-700">{t('interviews.workerNote', { note: interview.reschedule_note })}</span>}
        </p>
      )}
      {canCall && (
        <div className="mt-3">
          <UnlockContact workerId={interview.worker_id as string} applicationId={interview.application_id} />
        </div>
      )}
      {onOutcome && interview.status === 'scheduled' && (
        <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row">
          <Button fullWidth loading={busy} onClick={() => onOutcome('completed')} icon={<CheckCircle className="h-5 w-5" aria-hidden="true" />}>
            {t('interviews.markDone')}
          </Button>
          {slotStarted && (
            <Button variant="outline" fullWidth loading={busy} onClick={() => onOutcome('no-show')} icon={<AlertCircle className="h-5 w-5" aria-hidden="true" />}>
              {t('interviews.markNoShow')}
            </Button>
          )}
          <Button variant="ghost" fullWidth loading={busy} onClick={() => onOutcome('cancelled')} icon={<X className="h-5 w-5" aria-hidden="true" />}>
            {t('interviews.cancel')}
          </Button>
        </div>
      )}
    </Card>
  );
};
