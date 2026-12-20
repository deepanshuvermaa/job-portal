import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle, RotateCcw, Send, ShieldAlert } from 'lucide-react';
import { Button, Card, ErrorState, Input, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useApplyToJob, useJobAppliedState } from '../api';
import { ReportLink } from '../../profiles/components/ReportLink';

/** "Never pay for a job" with a one-tap Report (UX_PRINCIPLES rule 5). */
export const SafetyNotice: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { t } = useI18n();
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <ShieldAlert className="h-6 w-6 shrink-0 text-amber-700" aria-hidden="true" />
      <div className="flex-1">
        <p className="text-base font-semibold text-amber-900">{t('jobDetails.safeTitle')}</p>
        <p className="mt-0.5 text-base text-amber-900">{t('jobDetails.safeBody')}</p>
        <div className="mt-1 -ml-2">
          <ReportLink to={`/report/job/${jobId}`} label={t('jobDetails.report')} />
        </div>
      </div>
    </div>
  );
};

/** The server accepts this much; keep both in step (applications/schemas.ts COVER_LETTER_MAX). */
const COVER_LETTER_MAX = 500;

export const ApplyCard: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { t } = useI18n();
  const apply = useApplyToJob(jobId);
  const appliedState = useJobAppliedState(jobId);
  const [coverLetter, setCoverLetter] = useState('');
  const [expectedSalary, setExpectedSalary] = useState('');
  const [reapplying, setReapplying] = useState(false);
  const applied = apply.isSuccess || appliedState.data?.applied === true;
  const withdrew = !applied && appliedState.data?.status === 'withdrawn' && !reapplying;

  const submit = () =>
    apply.mutate(
      { cover_letter: coverLetter.trim() || null, expected_salary: expectedSalary ? Number(expectedSalary) : null },
      { onSuccess: () => toast.success(t('jobDetails.appliedToast')) }
    );

  if (applied) {
    return (
      <Card className="border-green-200 bg-green-50">
        <p className="flex items-center gap-2 text-lg font-semibold text-green-900">
          <CheckCircle className="h-6 w-6" aria-hidden="true" />
          {t('jobDetails.applied')}
        </p>
        <p className="mt-1 text-base text-green-900">{t('jobDetails.appliedHint')}</p>
        <Link to="/worker/applications" className="mt-2 inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">
          {t('jobDetails.myApplications')}
        </Link>
      </Card>
    );
  }

  if (withdrew) {
    return (
      <Card>
        <p className="text-lg font-semibold text-gray-900">{t('jobDetails.withdrewTitle')}</p>
        <p className="mt-1 text-base text-gray-700">{t('jobDetails.withdrewHint')}</p>
        <Button className="mt-3" size="xl" fullWidth onClick={() => setReapplying(true)} icon={<RotateCcw className="h-5 w-5" aria-hidden="true" />}>
          {t('jobDetails.applyAgain')}
        </Button>
      </Card>
    );
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('jobDetails.applyTitle')}</h2>
      <div className="mt-4 space-y-4">
        <Textarea
          label={t('jobDetails.coverLetter')}
          helperText={t('jobDetails.coverLetterHint', { count: coverLetter.length, max: COVER_LETTER_MAX })}
          maxLength={COVER_LETTER_MAX}
          value={coverLetter}
          onChange={(e) => setCoverLetter(e.target.value)}
          rows={4}
        />
        <Input
          type="number"
          inputMode="numeric"
          label={t('jobDetails.expectedSalary')}
          value={expectedSalary}
          onChange={(e) => setExpectedSalary(e.target.value.replace(/\D/g, ''))}
          placeholder="15000"
        />
        {apply.isError && <ErrorState compact error={apply.error} />}
        <Button size="xl" fullWidth onClick={submit} loading={apply.isPending} icon={<Send className="h-5 w-5" aria-hidden="true" />}>
          {t('jobDetails.apply')}
        </Button>
      </div>
    </Card>
  );
};
