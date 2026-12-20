import React from 'react';
import { Flag } from 'lucide-react';
import { Card, EmptyState, ErrorState, LoadMore, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { formatDate } from '../shared/lib/format';
import { roleHome } from '../shared/lib/routes';
import { useAuthStore } from '../store/authStore';
import { useMyReports, type Report } from '../features/reports/api';

const ReportItem: React.FC<{ report: Report }> = ({ report }) => {
  const { t, lang } = useI18n();
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-gray-900">
          {t(report.reported_job_id ? 'myReports.jobReport' : 'myReports.userReport')}
        </h2>
        <StatusBadge kind="report" status={report.status} size="sm" />
      </div>
      <p className="mt-2 text-base text-gray-800">{t('myReports.reason', { reason: t(`reportReasons.${report.reason}`) })}</p>
      {report.description && <p className="mt-1 text-base text-gray-700">{report.description}</p>}
      {report.admin_notes && (
        <div className="mt-3 rounded-lg border border-primary-200 bg-primary-50 p-3">
          <p className="text-base font-semibold text-primary-800">{t('myReports.adminResponse')}</p>
          <p className="text-base text-primary-900">{report.admin_notes}</p>
        </div>
      )}
      <p className="mt-3 flex flex-wrap gap-x-4 text-base text-gray-600">
        <span>{t('myReports.sent', { date: formatDate(report.created_at, lang) })}</span>
        {report.resolved_at && <span>{t('myReports.resolved', { date: formatDate(report.resolved_at, lang) })}</span>}
      </p>
    </Card>
  );
};

export const MyReports: React.FC = () => {
  const { t } = useI18n();
  const role = useAuthStore((s) => s.user?.role);
  const reports = useMyReports();
  const items = reports.data?.items ?? [];

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('myReports.title')} subtitle={t('myReports.subtitle')} />
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-4">
        {reports.isPending && <SkeletonList count={3} />}
        {reports.isError && !reports.data && <ErrorState error={reports.error} title={t('myReports.loadError')} onRetry={() => reports.refetch()} />}
        {reports.isSuccess && items.length === 0 && (
          <EmptyState
            icon={Flag}
            title={t('myReports.empty')}
            description={t('myReports.emptyHint')}
            action={{ label: t('myReports.emptyAction'), to: roleHome(role) }}
          />
        )}
        {items.map((report) => (
          <ReportItem key={report.id} report={report} />
        ))}
        <LoadMore query={reports} />
      </div>
    </div>
  );
};
