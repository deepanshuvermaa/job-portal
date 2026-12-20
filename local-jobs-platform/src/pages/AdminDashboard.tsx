import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle } from 'lucide-react';
import { Card, EmptyState, ErrorState, SkeletonList } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { useAdminStats } from '../features/admin/api';
import { AdminPage } from '../features/admin/components/AdminPage';
import { SlaBadge } from '../features/admin/components/SlaBadge';
import { QUEUES, useQueueSummary } from '../features/admin/queues.api';

const STAT_KEYS = [
  ['totalWorkers', 'adminOverview.workers'],
  ['totalEmployers', 'adminOverview.employers'],
  ['totalJobs', 'adminOverview.jobs'],
  ['totalApplications', 'adminOverview.applications'],
] as const;

export const AdminDashboard: React.FC = () => {
  const { t } = useI18n();
  const stats = useAdminStats();
  const queues = useQueueSummary();
  const failed = stats.isError ? stats : queues.isError ? queues : null;
  const waiting = QUEUES.filter((q) => (queues.data?.[q].total ?? 0) > 0);

  return (
    <AdminPage title={t('adminOverview.title')}>
      {failed && <ErrorState error={failed.error} title={t('adminOverview.loadError')} onRetry={() => { stats.refetch(); queues.refetch(); }} />}
      {(stats.isPending || queues.isPending) && !failed && <SkeletonList count={3} />}
      {stats.data && queues.data && (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {STAT_KEYS.map(([key, label]) => (
              <Card key={key}>
                <dt className="text-base text-gray-600">{t(label)}</dt>
                <dd className="text-3xl font-semibold text-gray-900">{stats.data[key]}</dd>
              </Card>
            ))}
          </dl>
          <section aria-labelledby="waiting-title" className="space-y-3">
            <h2 id="waiting-title" className="text-lg font-semibold text-gray-900">{t('adminOverview.waitingTitle')}</h2>
            {waiting.length === 0 && <EmptyState icon={CheckCircle} title={t('adminOverview.allClear')} description={t('adminOverview.allClearHint')} />}
            {waiting.map((queue) => {
              const info = queues.data[queue];
              return (
                <Link key={queue} to={`/admin/queues?queue=${queue}`} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                  <Card hoverable>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-2xl font-semibold text-gray-900">{info.total}</span>
                      <span className="flex-1 text-lg font-medium text-gray-900">{t(`adminQueues.${queue}`)}</span>
                      <SlaBadge hours={info.age_hours} sla={info.sla} />
                      <span className="inline-flex items-center gap-1 font-medium text-primary-700">{t('adminOverview.open')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </section>
        </div>
      )}
    </AdminPage>
  );
};
