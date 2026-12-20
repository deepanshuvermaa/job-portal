import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../../shared/lib/cn';
import { useI18n } from '../../../shared/lib/i18n';
import type { Sla } from '../queues.api';

const TONES: Record<Sla, string> = {
  ok: 'bg-gray-100 text-gray-700 border-gray-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
};
const MEANING: Record<Sla, string> = { ok: 'adminQueues.slaOk', amber: 'adminQueues.slaAmber', red: 'adminQueues.slaRed' };

/** How long an item has waited. The colour is never the only signal: the words and the title say it too. */
export const SlaBadge: React.FC<{ hours: number; sla: Sla }> = ({ hours, sla }) => {
  const { t } = useI18n();
  const label = hours >= 48 ? t('adminQueues.ageDays', { count: Math.floor(hours / 24) }) : t('adminQueues.ageHours', { count: hours });
  return (
    <span
      title={t(MEANING[sla])}
      data-sla={sla}
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-base font-medium', TONES[sla])}
    >
      <Clock className="h-4 w-4" aria-hidden="true" />
      {label}
      <span className="sr-only">{t(MEANING[sla])}</span>
    </span>
  );
};
