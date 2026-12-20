import React from 'react';
import { MailCheck } from 'lucide-react';
import { ButtonLink, Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatSalary } from '../../../shared/lib/format';
import { useMyInvites } from '../api';

/** Jobs whose employer invited the worker, above the feed, so an invite is never buried below the sort. */
export const InvitedJobs: React.FC = () => {
  const { t, lang } = useI18n();
  const invites = useMyInvites();
  if (!invites.data?.length) return null;
  return (
    <section aria-label={t('matching.invitesTitle')} className="space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
        <MailCheck className="h-5 w-5 text-primary-700" aria-hidden="true" />
        {t('matching.invitesTitle')}
      </h2>
      {invites.data.map((job) => {
        const employer = job.employer?.business_name;
        return (
          <Card key={job.id} className="border-primary-200 bg-primary-50">
            <p className="text-lg font-semibold text-gray-900">{job.title}</p>
            <p className="text-base text-gray-800">{employer ? t('matching.invitedBy', { employer }) : t('matching.invitedByEmployer')}</p>
            <p className="mt-1 text-base font-semibold text-green-800">{formatSalary(job.salary_min, job.salary_max, job.salary_type, lang)}</p>
            <ButtonLink to={`/worker/jobs/${job.id}`} fullWidth className="mt-3">
              {t('matching.applyNow')}
            </ButtonLink>
          </Card>
        );
      })}
    </section>
  );
};
