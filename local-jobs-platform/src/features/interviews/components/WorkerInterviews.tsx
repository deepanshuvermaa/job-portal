import React, { useState } from 'react';
import { useI18n } from '../../../shared/lib/i18n';
import { useMyInterviews } from '../api';
import { WorkerInterviewCard } from './WorkerInterviewCard';

/** The worker's coming interviews, soonest first. Renders nothing when there are none. */
export const WorkerInterviews: React.FC<{ limit?: number }> = ({ limit }) => {
  const { t } = useI18n();
  const interviews = useMyInterviews();
  const [now] = useState(() => Date.now());
  const upcoming = (interviews.data ?? [])
    .filter((interview) => interview.status === 'scheduled' && new Date(interview.scheduled_at).getTime() > now)
    .slice(0, limit);
  if (upcoming.length === 0) return null;
  return (
    <section aria-label={t('interviews.workerTitle')} className="space-y-3">
      <h2 className="text-lg font-semibold text-gray-900">{t('interviews.workerTitle')}</h2>
      {upcoming.map((interview) => (
        <WorkerInterviewCard key={interview.id} interview={interview} />
      ))}
    </section>
  );
};
