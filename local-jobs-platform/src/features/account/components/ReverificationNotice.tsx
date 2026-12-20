import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';

/** Shown to an approved employer who changed GST, PAN or documents and is waiting for a new check. */
export const ReverificationNotice: React.FC<{ needed?: boolean }> = ({ needed }) => {
  const { t } = useI18n();
  if (!needed) return null;
  return (
    <div role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="flex items-center gap-2 text-base font-semibold text-amber-900">
        <RefreshCw className="h-5 w-5" aria-hidden="true" />
        {t('reverification.title')}
      </p>
      <p className="mt-1 text-base text-amber-900">{t('reverification.body')}</p>
    </div>
  );
};
