import React from 'react';
import toast from 'react-hot-toast';
import { switchLanguage } from '../../../shared/lib/i18n';
import { Button } from '../../../shared/ui';
import type { Language } from '../../../types';
import { useAuthStrings } from '../strings';

const OPTIONS: { value: Language; label: string }[] = [
  { value: 'hi', label: 'हिंदी' },
  { value: 'en', label: 'EN' },
];

/** `हिंदी | EN` switch switching the app-wide language once its dictionary has loaded. */
export const LanguageToggle: React.FC = () => {
  const { s, lang } = useAuthStrings();
  return (
    <div role="group" aria-label={s.languageToggleLabel} className="flex gap-1">
      {OPTIONS.map((opt) => {
        const active = opt.value === lang;
        return (
          <Button
            key={opt.value}
            type="button"
            lang={opt.value}
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            onClick={() => switchLanguage(opt.value).catch(() => toast.error(s.errors.offline))}
            className="!h-12 min-w-[56px] !rounded-xl !px-3 !py-0 text-base"
          >
            {opt.label}
          </Button>
        );
      })}
    </div>
  );
};
