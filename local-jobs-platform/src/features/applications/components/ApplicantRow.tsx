import React from 'react';
import { useI18n } from '../../../shared/lib/i18n';
import { ApplicantCard, type Applicant } from './ApplicantCard';
import { HirePanel } from './HirePanel';
import type { ApplicationInterview, HireState } from '../api';

export type EmployerApplicant = Applicant & HireState & { interview?: ApplicationInterview | null };

interface ApplicantRowProps {
  applicant: EmployerApplicant;
  jobTitle: string;
  busy: boolean;
  onSchedule: () => void;
  onHire: () => void;
  onReject: () => void;
}

/** One applicant: the card, plus where the hire confirmation stands when it has started. */
export const ApplicantRow: React.FC<ApplicantRowProps> = ({ applicant, jobTitle, ...actions }) => {
  const { t } = useI18n();
  const started = applicant.status === 'hired' || Boolean(applicant.hire_confirmed_by_employer_at || applicant.hire_confirmed_by_worker_at);
  return (
    <div className="space-y-2">
      <ApplicantCard applicant={applicant} {...actions} />
      {started && (
        <HirePanel side="employer" application={applicant} counterpart={applicant.worker_profiles?.full_name || t('applicants.candidate')} jobTitle={jobTitle} />
      )}
    </div>
  );
};
