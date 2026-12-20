import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Chip } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { AdminPage } from '../components/AdminPage';
import { QueueView } from '../components/QueueView';
import { QUEUES, useQueueSummary, type QueueName } from '../queues.api';

const isQueue = (value: string | null): value is QueueName => QUEUES.some((q) => q === value);

export const AdminQueuesPage: React.FC = () => {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const requested = params.get('queue');
  const queue: QueueName = isQueue(requested) ? requested : 'employer_verification';
  const summary = useQueueSummary();

  return (
    <AdminPage title={t('adminQueues.title')} subtitle={t('adminQueues.subtitle')}>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('adminQueues.title')}>
        {QUEUES.map((name) => {
          const info = summary.data?.[name];
          return (
            <Chip key={name} selected={queue === name} onToggle={() => setParams({ queue: name }, { replace: true })}>
              {t(`adminQueues.${name}`)}
              {info && <span data-sla={info.sla} className={info.sla === 'red' ? 'font-bold text-red-700' : info.sla === 'amber' ? 'font-bold text-amber-700' : ''}>{` (${info.total})`}</span>}
            </Chip>
          );
        })}
      </div>
      <QueueView key={queue} queue={queue} />
    </AdminPage>
  );
};
