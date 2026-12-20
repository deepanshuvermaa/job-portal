import React from 'react';
import { cn } from '../lib/cn';
import { useI18n } from '../lib/i18n';

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('animate-pulse motion-reduce:animate-none rounded bg-gray-200', className)} aria-hidden="true" />
);

/** Placeholder rows for a list or card body while data loads. */
export const SkeletonList: React.FC<{ count?: number; className?: string }> = ({ count = 3, className }) => {
  const { t } = useI18n();
  return (
    <div className={cn('space-y-3', className)} role="status" aria-live="polite">
      <span className="sr-only">{t('ui.loading')}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-xl border border-gray-200 bg-white p-4">
          <Skeleton className="h-5 w-2/3 mb-3" />
          <Skeleton className="h-4 w-1/2 mb-2" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
};

/** Neutral full-page placeholder used as the lazy-route fallback. */
export const PageSkeleton: React.FC = () => (
  <div className="min-h-screen bg-gray-50" data-testid="page-skeleton">
    <div className="bg-white border-b border-gray-200 px-4 py-4">
      <Skeleton className="h-6 w-40" />
    </div>
    <div className="max-w-3xl mx-auto px-4 py-6">
      <SkeletonList count={3} />
    </div>
  </div>
);
