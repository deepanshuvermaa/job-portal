import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Flag, RefreshCw, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '../../../shared/ui';
import { cn } from '../../../shared/lib/cn';
import { useI18n } from '../../../shared/lib/i18n';
import type { QueueItemMap, QueueName } from '../queues.api';
import { HoldReasons } from './HoldReasons';
import { EmployerDocuments, WorkerDocuments } from './Documents';

const LINK = 'inline-flex min-h-[44px] items-center font-medium text-primary-700 underline';

const Place: React.FC<{ city: string | null; state: string | null }> = ({ city, state }) => (
  <span>{[city, state].filter(Boolean).join(', ')}</span>
);

const EmployerBody: React.FC<{ item: QueueItemMap['employer_verification'] }> = ({ item }) => {
  const { t } = useI18n();
  return (
    <>
      <p className="text-lg font-semibold text-gray-900">{item.business_name}</p>
      {item.is_reverification && (
        <p className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1 text-base font-medium text-amber-900">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('adminQueues.reverification')}
        </p>
      )}
      <p className="mt-1 text-base text-gray-700"><Place city={item.city} state={item.state} /> · {item.phone}</p>
      <p className="text-base text-gray-700">
        {t('adminQueues.gst', { value: item.gst_number ?? t('adminQueues.notGiven') })} · {t('adminQueues.pan', { value: item.pan_number ?? t('adminQueues.notGiven') })}
      </p>
      <EmployerDocuments employer={item} />
      <Link to={`/admin/users/${item.user_id}`} className={LINK}>{t('adminQueues.openUser')}</Link>
    </>
  );
};

const WorkerBody: React.FC<{ item: QueueItemMap['worker_id_check'] }> = ({ item }) => {
  const { t } = useI18n();
  const problem = Boolean(item.id_check && item.id_check !== 'passed');
  return (
    <>
      <p className="text-lg font-semibold text-gray-900">{item.full_name}</p>
      {item.aadhaar_name && <p className="text-base text-gray-700">{t('adminQueues.idName', { name: item.aadhaar_name })}</p>}
      <p className={cn('mt-1 inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-base font-medium', problem ? 'bg-amber-50 text-amber-900' : 'bg-gray-100 text-gray-800')}>
        {problem ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
        {t(`adminQueues.idCheck.${item.id_check ?? 'none'}`)}
      </p>
      <p className="mt-1 text-base text-gray-700"><Place city={item.city} state={item.state} /> · {item.phone}</p>
      {item.aadhaar_last4 && <p className="text-base text-gray-700">{t('adminQueues.aadhaarLast4', { value: item.aadhaar_last4 })}</p>}
      <WorkerDocuments worker={item} />
      <Link to={`/admin/users/${item.user_id}`} className={LINK}>{t('adminQueues.openUser')}</Link>
    </>
  );
};

const JobBody: React.FC<{ item: QueueItemMap['flagged_jobs'] }> = ({ item }) => {
  const { t } = useI18n();
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900">
        {item.title}
        {item.status === 'open' && <StatusBadge kind="job" status="open" size="sm" />}
      </p>
      <HoldReasons reasons={item.moderation_reasons} phrases={item.moderation_phrases} />
      <p className="mt-1 line-clamp-3 break-words text-base text-gray-700">{item.description}</p>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-base text-gray-700">
        {item.business_name && <span>{t('adminQueues.postedBy', { name: item.business_name })}</span>}
        <span>· {item.city}</span>
        {item.employer_verification && <StatusBadge kind="verification" status={item.employer_verification} size="sm" />}
      </p>
      <Link to={`/admin/jobs/${item.id}`} className={LINK}>{t('adminQueues.openJob')}</Link>
      {item.employer_id && <Link to={`/admin/users/${item.employer_id}`} className={`${LINK} ml-4`}>{t('adminQueues.openUser')}</Link>}
    </>
  );
};

const ReportBody: React.FC<{ item: QueueItemMap['reports'] }> = ({ item }) => {
  const { t } = useI18n();
  const reporter = [item.reporter_name, item.reporter_phone].filter(Boolean).join(' · ');
  return (
    <>
      <p className="inline-flex items-center gap-2 text-lg font-semibold text-gray-900">
        <AlertTriangle className="h-5 w-5 text-gray-500" aria-hidden="true" />
        {t('adminQueues.reportReason', { reason: t(`reportReasons.${item.reason}`) })}
      </p>
      <p className="mt-1 break-words text-base text-gray-700">{item.description}</p>
      {reporter && <p className="mt-1 text-base text-gray-700">{t('adminQueues.reportedBy', { name: reporter })}</p>}
      {item.reported_job_id && (
        <Link to={`/admin/jobs/${item.reported_job_id}`} className={LINK}>
          <Flag className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {t('adminQueues.reportedJob', { title: item.reported_job_title ?? t('adminQueues.openJob') })}
        </Link>
      )}
      {item.reported_user_id && (
        <Link to={`/admin/users/${item.reported_user_id}`} className={LINK}>
          {item.reported_user_name ? t('adminQueues.reportedUser', { name: item.reported_user_name }) : t('adminQueues.reportedUserUnnamed')}
        </Link>
      )}
    </>
  );
};

export const QueueItemBody: React.FC<{ queue: QueueName; item: QueueItemMap[QueueName] }> = ({ queue, item }) => {
  switch (queue) {
    case 'employer_verification': return <EmployerBody item={item as QueueItemMap['employer_verification']} />;
    case 'worker_id_check': return <WorkerBody item={item as QueueItemMap['worker_id_check']} />;
    case 'flagged_jobs': return <JobBody item={item as QueueItemMap['flagged_jobs']} />;
    case 'reports': return <ReportBody item={item as QueueItemMap['reports']} />;
  }
};
