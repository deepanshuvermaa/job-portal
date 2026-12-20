import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '../shared/lib/i18n';
import { onUpdateAvailable } from '../app/serviceWorker';

/** "A new version is ready, tap to refresh", instead of switching versions under the user. */
export const UpdatePrompt: React.FC = () => {
  const { t } = useI18n();
  const [apply, setApply] = useState<(() => void) | null>(null);

  useEffect(() => onUpdateAvailable((next) => setApply(() => next)), []);

  if (!apply) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[90] flex justify-center p-2">
      <button
        type="button"
        onClick={apply}
        className="flex min-h-[48px] w-full max-w-md items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 text-base font-medium text-white shadow-lg"
      >
        <RefreshCw className="h-5 w-5" aria-hidden="true" />
        <span>{t('ui.updateAvailable')}</span>
        <span className="font-semibold underline">{t('ui.updateNow')}</span>
      </button>
    </div>
  );
};
