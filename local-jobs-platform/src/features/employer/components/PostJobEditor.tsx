import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Save, Send } from 'lucide-react';
import { Button, Card, ErrorState } from '../../../shared/ui';
import { apiErrorDetails, getApiErrorCode, markErrorTold } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import { useCreateJob, useUpdateJob, type Job } from '../../jobs/api';
import {
  EMPTY_POST_JOB,
  POST_JOB_ERROR_ORDER,
  planLimitOf,
  savedMessageKey,
  serverPostJobErrors,
  toJobPayload,
  toPostJobForm,
  validatePostJob,
  type PostJobErrors,
  type PostJobForm,
} from '../postJobForm';
import { BasicsSection, ContactSection, LocationSection, PaySection, RequirementsSection, ScheduleSection, SkillsPerksSection } from './PostJobSections';

/** The plan limit is not a form mistake: the way forward is a bigger plan or a closed job. */
const PlanLimitNotice: React.FC<{ error: unknown }> = ({ error }) => {
  const { t } = useI18n();
  const limit = planLimitOf(error);
  const free = apiErrorDetails(error).free === true;
  const message = free && limit ? t('postJob.planLimitFree', { count: limit }) : limit ? t('postJob.planLimit', { count: limit }) : t('postJob.planLimitUnknown');
  return (
    <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="text-base font-semibold text-gray-900">{message}</p>
      <p className="mt-1 text-base text-gray-700">{t(free ? 'postJob.planLimitFreeHint' : 'postJob.planLimitHint')}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        {!free && (
          <Link to="/employer/pricing" className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-primary-600 px-4 font-semibold text-white">
            {t('postJob.seePlans')}
          </Link>
        )}
        <Link to="/employer/jobs" className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-gray-300 px-4 font-semibold text-gray-800">
          {t('postJob.myJobs')}
        </Link>
      </div>
    </div>
  );
};

/** The post-job form, empty for a new job or filled from `job` when editing one. */
export const PostJobEditor: React.FC<{ job?: Job }> = ({ job }) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const createJob = useCreateJob();
  const updateJob = useUpdateJob(job?.id ?? '');
  const save = job ? updateJob : createJob;
  const [form, setForm] = useState<PostJobForm>(() => (job ? toPostJobForm(job) : EMPTY_POST_JOB));
  const [errors, setErrors] = useState<PostJobErrors>({});
  const set = <K extends keyof PostJobForm>(field: K, value: PostJobForm[K]) => setForm((f) => ({ ...f, [field]: value }));

  const showErrors = (found: PostJobErrors) => {
    setErrors(found);
    const firstInvalid = POST_JOB_ERROR_ORDER.find((field) => found[field]);
    if (firstInvalid) document.getElementById(`post-${firstInvalid}`)?.focus();
    return Boolean(firstInvalid);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (showErrors(validatePostJob(form))) return;
    const options = {
      onSuccess: (result: { status?: string; moderation_reasons?: string[] }) => {
        toast.success(t(savedMessageKey(result, job?.status)));
        navigate('/employer/jobs');
      },
      // Every failure is shown inline (fields, the plan-limit notice or the error block), never as a toast too.
      onError: (error: unknown) => {
        markErrorTold(error);
        showErrors(serverPostJobErrors(error));
      },
    };
    if (job) updateJob.mutate(toJobPayload(form), options);
    else createJob.mutate(toJobPayload(form), options);
  };

  const sectionProps = { form, errors, set };
  const planLimit = save.isError && getApiErrorCode(save.error) === 'PLAN_LIMIT';
  const unmatched = save.isError && !planLimit && Object.keys(serverPostJobErrors(save.error)).length === 0;
  return (
    <Card>
      <form onSubmit={submit} noValidate className="space-y-5">
        <BasicsSection {...sectionProps} />
        <LocationSection {...sectionProps} />
        <PaySection {...sectionProps} />
        <ScheduleSection {...sectionProps} />
        <SkillsPerksSection {...sectionProps} />
        <RequirementsSection {...sectionProps} />
        <ContactSection {...sectionProps} />
        {planLimit && <PlanLimitNotice error={save.error} />}
        {unmatched && <ErrorState compact error={save.error} />}
        <Button type="submit" size="xl" fullWidth loading={save.isPending} icon={job ? <Save className="h-5 w-5" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}>
          {job ? t('postJob.saveChanges') : t('postJob.submit')}
        </Button>
      </form>
    </Card>
  );
};
