import React from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { ButtonLink } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatSalary } from '../../../shared/lib/format';
import { JobCard } from '../../jobs/components/JobCard';
import type { Job } from '../../jobs/api';
import { jobPath } from '../paths';

/** A public job card: opens the job's own page, with Apply (sign-in first when needed) and "send to a friend" on WhatsApp. */
export const ListingJob: React.FC<{ job: Job; apply: string | null }> = ({ job, apply }) => {
  const { t, lang } = useI18n();
  const path = jobPath(job, lang);
  const share = t('seoPages.shareText', {
    title: job.title,
    pay: formatSalary(job.salary_min, job.salary_max, job.salary_type, lang),
    place: job.city ?? '',
    url: `${window.location.origin}${path}`,
  });
  return (
    <JobCard
      job={job}
      to={path}
      actions={
        <div className="flex w-full gap-2">
          {apply && (
            <ButtonLink to={apply} size="lg" className="flex-1" icon={<Send className="h-5 w-5" aria-hidden="true" />}>
              {t('seoPages.apply')}
            </ButtonLink>
          )}
          <a
            href={`https://wa.me/?text=${encodeURIComponent(share)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('seoPages.shareWhatsApp')}
            title={t('seoPages.shareWhatsApp')}
            className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border-2 border-gray-300 bg-white text-green-600 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2"
          >
            <MessageCircle className="h-6 w-6" aria-hidden="true" />
          </a>
        </div>
      }
    />
  );
};
