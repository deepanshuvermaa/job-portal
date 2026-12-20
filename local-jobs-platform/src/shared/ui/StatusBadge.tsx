import React from 'react';
import { cn } from '../lib/cn';
import { useI18n } from '../lib/i18n';
import { STATUS_TONES, statusTone, type StatusKind, type StatusTone } from './statusTones';

const TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-green-50 text-green-800 border-green-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-primary-50 text-primary-700 border-primary-200',
  gray: 'bg-gray-100 text-gray-700 border-gray-200',
};

const DOT_CLASSES: Record<StatusTone, string> = {
  green: 'bg-green-600',
  amber: 'bg-amber-500',
  red: 'bg-red-600',
  blue: 'bg-primary-600',
  gray: 'bg-gray-500',
};

export interface StatusBadgeProps {
  kind: StatusKind;
  status: string | null | undefined;
  size?: 'sm' | 'md';
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ kind, status, size = 'md', className }) => {
  const { t } = useI18n();
  const tone = statusTone(kind, status);
  const known = Boolean(status && STATUS_TONES[kind][status]);
  const label = known ? t(`status.${kind}.${status}`) : (status ?? '').replace(/[-_]/g, ' ');

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap',
        size === 'sm' ? 'px-2 py-0.5 text-base' : 'px-3 py-1 text-base',
        TONE_CLASSES[tone],
        className
      )}
      data-status={status ?? ''}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASSES[tone])} aria-hidden="true" />
      {label}
    </span>
  );
};
