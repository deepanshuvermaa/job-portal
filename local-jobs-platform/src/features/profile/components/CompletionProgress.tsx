import React from 'react';
import { useI18n } from '../../../shared/lib/i18n';
import type { ProfileCompletion } from '../api';

/** The server's percentage as a bar. The number is shown in words too, so colour is not the only cue. */
export const CompletionProgress: React.FC<{ completion: ProfileCompletion }> = ({ completion }) => {
  const { t } = useI18n();
  const label = t('profile.progress', { percent: completion.percent });
  return (
    <div>
      <p className="text-base font-semibold text-gray-900">{label}</p>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={completion.percent}
        className="mt-2 h-3 overflow-hidden rounded-full bg-gray-200"
      >
        <div className="h-full rounded-full bg-primary-600 transition-[width]" style={{ width: `${completion.percent}%` }} />
      </div>
    </div>
  );
};
