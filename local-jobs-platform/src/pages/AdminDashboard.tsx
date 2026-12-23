import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle, PlusCircle } from 'lucide-react';
import { Card, EmptyState, ErrorState, SkeletonList, StatusBadge } from '../shared/ui';
import { formatDate } from '../shared/lib/format';
import { useI18n } from '../shared/lib/i18n';
import { useAdminJobs, useAdminMe, useAdminStats, useCan } from '../features/admin/api';
import { AdminPage } from '../features/admin/components/AdminPage';
import { SlaBadge } from '../features/admin/components/SlaBadge';
import { useUserSearch } from '../features/admin/insight.api';
import { ADMIN_TABS } from '../features/admin/nav';
import { QUEUES, useQueueSummary } from '../features/admin/queues.api';

/** Each number opens the list behind it; applications have no list of their own, so that one stays a number. */
const STATS = [
  ['totalWorkers', 'adminOverview.workers', '/admin/users?role=worker'],
  ['totalEmployers', 'adminOverview.employers', '/admin/users?role=employer'],
  ['totalJobs', 'adminOverview.jobs', '/admin/jobs'],
  ['totalApplications', 'adminOverview.applications', null],
] as const;

const NEWEST = 5;
const tile = 'block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500';

/** The newest jobs and people, so the console never opens on an empty screen. */
const Newest: React.FC = () => {
  const { t, lang } = useI18n();
  const canJobs = useCan('jobs.moderate');
  const canUsers = useCan('users.view');
  const jobs = useAdminJobs({});
  const people = useUserSearch('', false);
  const newestJobs = (jobs.data?.pages.flat() ?? []).slice(0, NEWEST);
  const newestPeople = (people.data?.pages.flat() ?? []).slice(0, NEWEST);
  const list = 'divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white';
  const row = 'flex min-h-[56px] items-center gap-3 px-4 py-2 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500';

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {canJobs && (
        <section aria-labelledby="newest-jobs" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="newest-jobs" className="text-lg font-semibold text-gray-900">{t('adminOverview.newestJobs')}</h2>
            <Link to="/admin/jobs" className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary-700">{t('adminOverview.seeAll')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
          {jobs.isPending && <SkeletonList count={2} />}
          {jobs.isSuccess && newestJobs.length === 0 && <p className="text-base text-gray-600">{t('adminOverview.noJobs')}</p>}
          {newestJobs.length > 0 && (
            <ul className={list}>
              {newestJobs.map((job) => (
                <li key={job.id}>
                  <Link to={`/admin/jobs/${job.id}`} className={row}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold text-gray-900">{job.title}</span>
                      <span className="block truncate text-base text-gray-600">{[job.employer?.business_name, job.city, formatDate(job.created_at, lang)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <StatusBadge kind="job" status={job.status} size="sm" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {canUsers && (
        <section aria-labelledby="newest-people" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="newest-people" className="text-lg font-semibold text-gray-900">{t('adminOverview.newestPeople')}</h2>
            <Link to="/admin/users" className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary-700">{t('adminOverview.seeAll')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
          {people.isPending && <SkeletonList count={2} />}
          {newestPeople.length > 0 && (
            <ul className={list}>
              {newestPeople.map((person) => (
                <li key={person.id}>
                  <Link to={`/admin/users/${person.id}`} className={row}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold text-gray-900">{person.name ?? t('adminUsers.unnamed')}</span>
                      <span className="block text-base text-gray-600">{person.phone}</span>
                    </span>
                    <span className="rounded-full bg-gray-100 px-3 py-0.5 text-base text-gray-700">{t(`adminUsers.role.${person.role}`)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export const AdminDashboard: React.FC = () => {
  const { t } = useI18n();
  const stats = useAdminStats();
  const queues = useQueueSummary();
  const permissions = useAdminMe().data?.permissions ?? [];
  const failed = stats.isError ? stats : queues.isError ? queues : null;
  const waiting = QUEUES.filter((q) => (queues.data?.[q].total ?? 0) > 0);
  const sections = ADMIN_TABS.filter((tab) => tab.to !== '/admin/dashboard' && permissions.includes(tab.permission));

  return (
    <AdminPage title={t('adminOverview.title')}>
      {failed && <ErrorState error={failed.error} title={t('adminOverview.loadError')} onRetry={() => { stats.refetch(); queues.refetch(); }} />}
      {(stats.isPending || queues.isPending) && !failed && <SkeletonList count={3} />}
      {stats.data && queues.data && (
        <div className="space-y-8">
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {STATS.map(([key, label, to]) => {
              const body = (
                <Card hoverable={Boolean(to)} className="h-full">
                  <p className="text-base text-gray-600">{t(label)}</p>
                  <p className="flex items-end justify-between gap-2">
                    <span className="text-3xl font-semibold text-gray-900">{stats.data[key]}</span>
                    {to && <ArrowRight className="mb-1 h-5 w-5 text-primary-700" aria-hidden="true" />}
                  </p>
                </Card>
              );
              return (
                <li key={key} className="h-full">
                  {to ? <Link to={to} className={`${tile} h-full`} aria-label={t('adminOverview.openList', { what: t(label), count: stats.data[key] })}>{body}</Link> : body}
                </li>
              );
            })}
          </ul>

          {permissions.includes('jobs.moderate') && (
            <Link to="/admin/jobs/new" className={tile}>
              <Card hoverable className="border-primary-200 bg-primary-50">
                <div className="flex items-center gap-3">
                  <PlusCircle className="h-8 w-8 flex-none text-primary-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-semibold text-gray-900">{t('adminOverview.postForEmployer')}</span>
                    <span className="block text-base text-gray-700">{t('adminOverview.postForEmployerHint')}</span>
                  </span>
                  <ArrowRight className="h-5 w-5 text-primary-700" aria-hidden="true" />
                </div>
              </Card>
            </Link>
          )}

          <section aria-labelledby="waiting-title" className="space-y-3">
            <h2 id="waiting-title" className="text-lg font-semibold text-gray-900">{t('adminOverview.waitingTitle')}</h2>
            {waiting.length === 0 && <EmptyState icon={CheckCircle} title={t('adminOverview.allClear')} description={t('adminOverview.allClearHint')} />}
            {waiting.map((queue) => {
              const info = queues.data[queue];
              return (
                <Link key={queue} to={`/admin/queues?queue=${queue}`} className={tile}>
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

          <Newest />

          <section aria-labelledby="sections-title" className="space-y-3">
            <h2 id="sections-title" className="text-lg font-semibold text-gray-900">{t('adminOverview.sections')}</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {sections.map((tab) => {
                const Icon = tab.icon;
                return (
                  <li key={tab.to}>
                    <Link to={tab.to} className={`${tile} h-full`}>
                      <Card hoverable className="flex h-full flex-col gap-2">
                        <Icon className="h-6 w-6 text-primary-700" aria-hidden="true" />
                        <span className="text-base font-semibold text-gray-900">{t(tab.labelKey)}</span>
                        <span className="text-base text-gray-600">{t(`adminOverview.hint.${tab.to.split('/')[2]}`)}</span>
                      </Card>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </AdminPage>
  );
};
