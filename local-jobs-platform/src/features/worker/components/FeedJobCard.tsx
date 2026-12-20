import React from 'react';
import { Bookmark, BookmarkCheck, Eye } from 'lucide-react';
import { Button, ButtonLink, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { InvitedLine } from '../../matching/components/InvitedLine';
import { MatchReasonsLine } from '../../matching/components/MatchReasonsLine';
import { MatchTierBadge } from '../../matching/components/MatchTierBadge';
import { JobCard } from '../../jobs/components/JobCard';
import type { Job } from '../../jobs/api';

interface FeedJobCardProps {
  job: Job;
  saved: boolean;
  saving: boolean;
  applicationStatus?: string;
  onToggleSave: () => void;
}

/** A job in the worker's feed: View job is the primary action, Save the secondary one. */
export const FeedJobCard: React.FC<FeedJobCardProps> = ({ job, saved, saving, applicationStatus, onToggleSave }) => {
  const { t } = useI18n();
  const to = `/worker/jobs/${job.id}`;

  return (
    <JobCard
      job={job}
      to={to}
      badges={
        <>
          {job.match_tier && <MatchTierBadge tier={job.match_tier} />}
          {applicationStatus && <StatusBadge kind="application" status={applicationStatus} size="sm" />}
        </>
      }
      meta={
        (job.invited_at || job.match_reasons) && (
          <div className="space-y-1">
            {job.invited_at && <InvitedLine employerName={(job.employer || job.employer_profiles)?.business_name} />}
            {job.match_reasons && <MatchReasonsLine reasons={job.match_reasons} />}
          </div>
        )
      }
      actions={
        <>
          <ButtonLink to={to} fullWidth icon={<Eye className="h-5 w-5" aria-hidden="true" />}>
            {t('jobCard.viewJob')}
          </ButtonLink>
          <Button
            variant="outline"
            fullWidth
            onClick={onToggleSave}
            loading={saving}
            aria-pressed={saved}
            icon={saved ? <BookmarkCheck className="h-5 w-5" aria-hidden="true" /> : <Bookmark className="h-5 w-5" aria-hidden="true" />}
          >
            {saved ? t('jobCard.saved') : t('jobCard.save')}
          </Button>
        </>
      }
    />
  );
};
