import React from 'react';
import { Chip } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';

export type JobTab = 'applicants' | 'suggested';

/** Applicants | Suggested workers on an employer's job; the second is offered only while the job is open. */
export const JobTabs: React.FC<{ tab: JobTab; onChange: (tab: JobTab) => void; showSuggested: boolean }> = ({ tab, onChange, showSuggested }) => {
  const { t } = useI18n();
  if (!showSuggested) return null;
  return (
    <div role="group" className="flex flex-wrap gap-2">
      <Chip selected={tab === 'applicants'} onToggle={() => onChange('applicants')}>
        {t('matching.tabApplicants')}
      </Chip>
      <Chip selected={tab === 'suggested'} onToggle={() => onChange('suggested')}>
        {t('matching.tabSuggested')}
      </Chip>
    </div>
  );
};
