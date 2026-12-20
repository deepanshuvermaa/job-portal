import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { StatusBadge } from '../../../shared/ui';
import { cn } from '../../../shared/lib/cn';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatRelativeTime } from '../../../shared/lib/format';
import type { WorkerApplication } from '../api';

type TimelineApplication = Pick<WorkerApplication, 'status' | 'created_at' | 'status_updated_at' | 'hired_at' | 'interview'>;

interface Step {
  key: string;
  label: string;
  at: string | null | undefined;
  /** Relative ("2 days ago") for what happened; a calendar date for the interview that is coming. */
  absolute?: boolean;
}

/** The steps this application has, from real timestamps: applied, shortlisted, interview (when there is one), hired. */
function timelineSteps(application: TimelineApplication): { steps: Step[]; reached: number } {
  const interview = application.interview && application.interview.status !== 'cancelled' ? application.interview : null;
  const steps: Step[] = [
    { key: 'applied', label: 'timeline.applied', at: application.created_at },
    { key: 'shortlisted', label: 'timeline.shortlisted', at: application.status === 'pending' ? null : application.status_updated_at },
    ...(interview ? [{ key: 'interview', label: 'timeline.interview', at: interview.scheduled_at, absolute: true }] : []),
    { key: 'hired', label: 'timeline.hired', at: application.hired_at },
  ];
  const lastKey = application.status === 'hired' ? 'hired' : interview ? 'interview' : application.status === 'shortlisted' ? 'shortlisted' : 'applied';
  return { steps, reached: steps.findIndex((step) => step.key === lastKey) };
}

/** The forward path of an application (CONTRACTS §6 A12); rejected and withdrawn end it early. */
export const ApplicationTimeline: React.FC<{ application: TimelineApplication }> = ({ application }) => {
  const { t, lang } = useI18n();
  if (application.status === 'rejected' || application.status === 'withdrawn') {
    return (
      <p className="flex flex-wrap items-center gap-2 text-base text-gray-700">
        <StatusBadge kind="application" status={application.status} size="sm" />
        {formatRelativeTime(application.status_updated_at || application.created_at, lang)}
      </p>
    );
  }
  const { steps, reached } = timelineSteps(application);
  // Four labelled steps do not fit side by side on a phone, least of all in Hindi, so below `sm` the
  // timeline is a vertical list; from `sm` up each step is an equal-width column with wrapping labels.
  return (
    <ol aria-label={t('timeline.label')} className="flex flex-col sm:flex-row sm:items-start">
      {steps.map((step, index) => {
        const done = index <= reached;
        const when = step.at && done ? (step.absolute ? formatDate(step.at, lang) : formatRelativeTime(step.at, lang)) : null;
        return (
          <li
            key={step.key}
            aria-current={index === reached ? 'step' : undefined}
            className="flex min-w-0 gap-3 sm:flex-1 sm:basis-0 sm:flex-col sm:items-center sm:gap-0 sm:text-center"
          >
            <div className="flex flex-col items-center sm:w-full sm:flex-row">
              <span className={cn('w-0.5 flex-1 sm:h-0.5 sm:w-auto', index === 0 ? 'invisible' : done ? 'bg-green-600' : 'bg-gray-300')} />
              {done ? <CheckCircle2 className="h-6 w-6 shrink-0 text-green-700" aria-hidden="true" /> : <Circle className="h-6 w-6 shrink-0 text-gray-400" aria-hidden="true" />}
              <span className={cn('w-0.5 flex-1 sm:h-0.5 sm:w-auto', index === steps.length - 1 ? 'invisible' : index < reached ? 'bg-green-600' : 'bg-gray-300')} />
            </div>
            <div className="min-w-0 pb-3 sm:px-1 sm:pb-0">
              <span className={cn('block break-words text-base leading-snug sm:mt-1', done ? 'font-medium text-gray-900' : 'text-gray-600')}>{t(step.label)}</span>
              {when && <span className="block text-base text-gray-600">{when}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
