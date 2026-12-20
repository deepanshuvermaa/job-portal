import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FileText } from 'lucide-react';
import { Chip, EmptyState, ErrorState, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { apiErrorMessage } from '../shared/lib/apiError';
import type { ReportStatus } from '../types';
import { useAdminReports, useUpdateReportStatus, type Report } from '../features/reports/api';
import { AdminPage } from '../features/admin/components/AdminPage';
import { AdminReportCard } from '../features/admin/components/AdminReportCard';

const REPORT_STATUSES: ReportStatus[] = ['pending', 'investigating', 'reviewed', 'resolved', 'dismissed'];

export const AdminReports: React.FC = () => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const [filter, setFilter] = useState<ReportStatus>('pending');
  const reports = useAdminReports(filter);
  const update = useUpdateReportStatus();
  const items = reports.data ?? [];

  const changeStatus = async (report: Report, status: ReportStatus, notes: string, takeDown = false) => {
    if (status === 'dismissed') {
      const ok = await confirmAction({
        title: t('adminReports.confirmDismissTitle'),
        message: t('adminReports.confirmDismissBody'),
        confirmLabel: t('adminReports.dismiss'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (takeDown) {
      const ok = await confirmAction({
        title: t('adminReports.confirmTakeDownTitle'),
        message: t('adminReports.confirmTakeDownBody'),
        confirmLabel: t('adminReports.takeDown'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    update.mutate(
      {
        reportId: report.id,
        status,
        notes: notes.trim() || undefined,
        ...(takeDown ? { takeDownReason: report.reason === 'fraud' ? 'looks_like_scam' : 'policy_violation' } : {}),
      },
      { onSuccess: () => toast.success(t(takeDown ? 'adminReports.takenDown' : 'adminReports.updated')), onError: (error) => toast.error(apiErrorMessage(error, t)) }
    );
  };

  return (
    <AdminPage title={t('adminReports.title')} subtitle={t('adminReports.subtitle')}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('adminReports.title')}>
          {REPORT_STATUSES.map((status) => (
            <Chip key={status} selected={filter === status} onToggle={() => setFilter(status)}>
              {t(`status.report.${status}`)}
            </Chip>
          ))}
        </div>
        {reports.isPending && <SkeletonList count={3} />}
        {reports.isError && <ErrorState error={reports.error} title={t('adminReports.loadError')} onRetry={() => reports.refetch()} />}
        {reports.isSuccess && items.length === 0 && (
          <EmptyState icon={FileText} title={t('adminReports.empty')} description={t('adminReports.emptyHint')} />
        )}
        {items.map((report) => (
          <AdminReportCard
            key={report.id}
            report={report}
            busy={update.isPending && update.variables?.reportId === report.id}
            onUpdate={(status, notes, takeDown) => changeStatus(report, status, notes, takeDown)}
          />
        ))}
      </div>
    </AdminPage>
  );
};
