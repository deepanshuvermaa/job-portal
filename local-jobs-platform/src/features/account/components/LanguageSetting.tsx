import React from 'react';
import { Languages } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { LanguageToggle } from '../../auth/components/LanguageToggle';

/**
 * Language switch for signed-in people (W-05). The switch is instant; `useLanguageSync` saves it to the
 * account so WhatsApp, push and the inbox follow. Shared phones change hands, so it is one tap away.
 */
export const LanguageSetting: React.FC = () => {
  const { t } = useI18n();
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
      <div className="min-w-0 flex-1">
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <Languages className="h-5 w-5 text-primary-600" aria-hidden="true" />
          {t('language.title')}
        </h2>
        <p className="text-base text-gray-700">{t('language.hint')}</p>
      </div>
      <LanguageToggle />
    </section>
  );
};
