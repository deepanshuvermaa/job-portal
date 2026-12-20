import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';

/** Reasons that mean a person should read the wording; "new employer" alone is only a waiting line. */
const CONTENT_HOLDS = ['risky_phrase', 'edited_after_approval'];

/** Why a job waits for an admin: a "Held" marker when its wording tripped a check, then each reason and the words that matched. */
export const HoldReasons: React.FC<{ reasons?: string[]; phrases?: string[] }> = ({ reasons = [], phrases = [] }) => {
  const { t } = useI18n();
  if (reasons.length === 0) return null;
  const held = reasons.some((reason) => CONTENT_HOLDS.includes(reason));
  return (
    <div className="mt-1 space-y-1">
      <ul className="flex flex-wrap items-center gap-2">
        {held && (
          <li className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-0.5 text-base font-semibold text-amber-900">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            {t('adminHold.held')}
          </li>
        )}
        {reasons.map((reason) => (
          <li key={reason} className="rounded-full bg-gray-100 px-3 py-0.5 text-base text-gray-800">{t(`adminHold.${reason}`)}</li>
        ))}
      </ul>
      {phrases.length > 0 && <p className="text-base font-medium text-amber-900">{t('adminHold.phrases', { phrases: phrases.join(', ') })}</p>}
    </div>
  );
};
