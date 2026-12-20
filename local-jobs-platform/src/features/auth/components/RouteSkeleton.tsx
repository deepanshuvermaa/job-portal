import React from 'react';
import { useAuthStrings } from '../strings';

/** Neutral page skeleton while the session is being restored (UX rule 7: skeletons, not spinners). */
export const RouteSkeleton: React.FC = () => {
  const { s } = useAuthStrings();
  return (
    <div role="status" aria-live="polite" className="min-h-[100dvh] bg-gray-50">
      <span className="sr-only">{s.loading}</span>
      <div className="h-1 w-full overflow-hidden bg-primary-100" aria-hidden="true">
        <div className="h-full w-1/3 bg-primary-600 motion-safe:animate-pulse" />
      </div>
      <div className="mx-auto max-w-3xl space-y-4 px-5 py-6 motion-safe:animate-pulse" aria-hidden="true">
        <div className="h-8 w-40 rounded-lg bg-gray-200" />
        <div className="h-28 rounded-xl bg-white shadow-sm ring-1 ring-gray-100" />
        <div className="h-28 rounded-xl bg-white shadow-sm ring-1 ring-gray-100" />
        <div className="h-28 rounded-xl bg-white shadow-sm ring-1 ring-gray-100" />
      </div>
    </div>
  );
};
