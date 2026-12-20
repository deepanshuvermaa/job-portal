import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink, UserRound } from 'lucide-react';
import { Button, Card, StatusBadge, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate } from '../../../shared/lib/format';
import type { ReportStatus } from '../../../types';
import type { Report, ReportParty } from '../../reports/api';
import { useCan } from '../api';

const FINAL: ReportStatus[] = ['resolved', 'dismissed'];

/** A job can only be taken down while it waits for review or is live. */
const TAKEDOWN_STATUSES = ['draft', 'open'];

const partyLabel = (party: ReportParty | null | undefined, fallback: string) =>
  party?.name && party.phone ? `${party.name} (${party.phone})` : (party?.name ?? party?.phone ?? fallback);

const LINK = 'inline-flex min-h-[44px] items-center gap-1 font-medium text-primary-700 underline';

export const AdminReportCard: React.FC<{
  report: Report;
  busy: boolean;
  onUpdate: (status: ReportStatus, notes: string, takeDown?: boolean) => void;
}> = ({ report, busy, onUpdate }) => {
  const { t, lang } = useI18n();
  const [notes, setNotes] = useState('');
  const open = !FINAL.includes(report.status);
  const canTakeDown = useCan('jobs.moderate') && TAKEDOWN_STATUSES.includes(report.reported_job?.status ?? '');

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-gray-500" aria-hidden="true" />
        <h2 className="text-base font-semibold text-gray-900">
          {t(report.reported_job_id ? 'adminReports.jobReport' : 'adminReports.userReport')}
        </h2>
        <StatusBadge kind="report" status={report.status} size="sm" />
      </div>
      <div className="mt-3 space-y-1 text-base text-gray-800">
        <p>{t('adminReports.reporter', { who: partyLabel(report.reporter, t('adminReports.unknown')) })}</p>
        <p>{t('adminReports.reason', { reason: t(`reportReasons.${report.reason}`) })}</p>
        {report.description && <p className="text-gray-700">{report.description}</p>}
        {report.reported_job_id && (
          <Link to={`/admin/jobs/${report.reported_job_id}`} className={LINK}>
            {t('adminReports.openJob', { title: report.reported_job?.title ?? t('adminReports.unknown') })} <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
        {report.reported_user_id && (
          <Link to={`/admin/users/${report.reported_user_id}`} className={LINK}>
            <UserRound className="h-4 w-4" aria-hidden="true" />
            {t('adminReports.openUser', { name: partyLabel(report.reported_user, t('adminReports.unknown')) })}
          </Link>
        )}
      </div>
      {report.admin_notes && (
        <div className="mt-3 rounded-lg border border-primary-200 bg-primary-50 p-3">
          <p className="text-base font-semibold text-primary-800">{t('adminReports.adminNotes')}</p>
          <p className="text-base text-primary-900">{report.admin_notes}</p>
        </div>
      )}
      <p className="mt-3 flex flex-wrap gap-x-4 text-base text-gray-600">
        <span>{t('adminReports.submitted', { date: formatDate(report.created_at, lang) })}</span>
        {report.resolved_at && <span>{t('adminReports.resolvedOn', { date: formatDate(report.resolved_at, lang) })}</span>}
      </p>
      {open && (
        <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">
          <Textarea
            label={t('adminReports.notesLabel')}
            placeholder={t('adminReports.notesPlaceholder')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />
          <div className="flex flex-wrap gap-2">
            {report.status === 'pending' && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onUpdate('investigating', notes)}>
                {t('adminReports.markInvestigating')}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onUpdate('reviewed', notes)}>
              {t('adminReports.markReviewed')}
            </Button>
            <Button size="sm" loading={busy} onClick={() => onUpdate('resolved', notes)}>
              {t('adminReports.resolve')}
            </Button>
            {canTakeDown && (
              <Button variant="danger" size="sm" disabled={busy} onClick={() => onUpdate('resolved', notes, true)}>
                {t('adminReports.takeDown')}
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onUpdate('dismissed', notes)}>
              {t('adminReports.dismiss')}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
};
