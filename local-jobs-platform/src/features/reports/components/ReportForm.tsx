import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, Flag } from 'lucide-react';
import { Button, Card, Chip, ErrorState, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useCreateReport, type ReportReason } from '../api';

export type ReportTarget = { kind: 'job'; jobId: string } | { kind: 'user'; userId: string };

interface ReportFormProps {
  target: ReportTarget;
  reasons: ReportReason[];
  onDone: () => void;
}

type Errors = Partial<Record<'reason' | 'details', string>>;

/** The server refuses descriptions shorter than this (reports/schemas.ts). */
const MIN_DETAILS = 10;

const Sent: React.FC<{ onDone: () => void; already: boolean }> = ({ onDone, already }) => {
  const { t } = useI18n();
  return (
    <Card className="text-center">
      <CheckCircle className="mx-auto h-12 w-12 text-green-600" aria-hidden="true" />
      <h2 className="mt-3 text-xl font-semibold text-gray-900">{t(already ? 'reportForm.alreadyTitle' : 'reportForm.sentTitle')}</h2>
      <p className="mt-1 text-base text-gray-700">{t(already ? 'reportForm.alreadyBody' : 'reportForm.sentBody')}</p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Button onClick={onDone}>{t('reportForm.goBack')}</Button>
        <Link to="/reports" className="inline-flex min-h-[48px] items-center justify-center rounded-lg px-6 text-base font-semibold text-primary-700 underline">
          {t('reportForm.seeMyReports')}
        </Link>
      </div>
    </Card>
  );
};

/** Pick a reason, say what happened, send. Validates on submit and moves focus to the first problem. */
export const ReportForm: React.FC<ReportFormProps> = ({ target, reasons, onDone }) => {
  const { t } = useI18n();
  const report = useCreateReport();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  if (report.isSuccess) return <Sent onDone={onDone} already={report.data.already_reported} />;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    if (!reason) found.reason = t('reportForm.reasonRequired');
    if (!details.trim()) found.details = t('reportForm.detailsRequired');
    else if (details.trim().length < MIN_DETAILS) found.details = t('reportForm.detailsTooShort');
    setErrors(found);
    if (found.reason) return document.getElementById('report-reason-first')?.focus();
    if (found.details) return document.getElementById('report-details')?.focus();
    report.mutate({
      ...(target.kind === 'job' ? { reported_job_id: target.jobId } : { reported_user_id: target.userId }),
      reason: reason as ReportReason,
      description: details.trim(),
    });
  };

  return (
    <Card>
      <form onSubmit={submit} noValidate className="space-y-5">
        <p className="text-base text-gray-700">{t('reportForm.intro')}</p>
        <fieldset aria-describedby={errors.reason ? 'report-reason-error' : undefined}>
          <legend className="mb-2 text-base font-semibold text-gray-800">{t('reportForm.reason')}</legend>
          <div className="flex flex-wrap gap-2">
            {reasons.map((value, index) => (
              <Chip
                key={value}
                id={index === 0 ? 'report-reason-first' : undefined}
                selected={reason === value}
                onToggle={() => setReason(value)}
              >
                {t(`reportReasons.${value}`)}
              </Chip>
            ))}
          </div>
          {errors.reason && (
            <p id="report-reason-error" role="alert" className="mt-2 text-base text-red-700">
              {errors.reason}
            </p>
          )}
        </fieldset>
        <Textarea
          id="report-details"
          label={t('reportForm.details')}
          helperText={t('reportForm.detailsHint')}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          error={errors.details}
          rows={5}
          required
        />
        {report.isError && <ErrorState compact error={report.error} />}
        <Button type="submit" size="xl" fullWidth loading={report.isPending} icon={<Flag className="h-5 w-5" aria-hidden="true" />}>
          {t('reportForm.submit')}
        </Button>
        <p className="text-base text-gray-600">{t('reportForm.falseReportNote')}</p>
      </form>
    </Card>
  );
};
