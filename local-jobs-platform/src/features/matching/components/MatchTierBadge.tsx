import React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '../../../shared/lib/cn';
import { useI18n } from '../../../shared/lib/i18n';
import type { MatchTier } from '../api';

/** "Good match" (70+) reads darker than "Close match" (50-69); the number itself is never shown. */
export const MatchTierBadge: React.FC<{ tier: MatchTier }> = ({ tier }) => {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-base font-medium',
        tier === 'good' ? 'border-primary-300 bg-primary-50 text-primary-800' : 'border-gray-200 bg-gray-50 text-gray-700'
      )}
    >
      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
      {t(tier === 'good' ? 'matching.tierGood' : 'matching.tierClose')}
    </span>
  );
};
