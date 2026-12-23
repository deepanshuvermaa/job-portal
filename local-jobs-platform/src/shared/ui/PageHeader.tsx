import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useSafeBack } from '../lib/useSafeBack';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Where Back goes when there is no in-app history (deep link, fresh tab). Defaults to the role home. */
  backTo?: string;
  showBack?: boolean;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, backTo, showBack = true, actions }) => {
  const { t } = useI18n();
  const goBack = useSafeBack(backTo);
  useDocumentTitle(title);

  return (
    <header className="bg-white border-b border-gray-200">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-2">
        {showBack && (
          <button
            type="button"
            onClick={goBack}
            className="-ml-2 h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
            aria-label={t('ui.back')}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-gray-900 truncate">{title}</h1>
          {subtitle && <p className="text-base text-gray-600 truncate">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </header>
  );
};
