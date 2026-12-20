import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useOpenJobsCount } from '../api';
import { fillText, formatCount, useAuthStrings } from '../strings';

/** Desktop-only left half: value proposition, live proof and three trust points. */
export const BrandPanel: React.FC = () => {
  const { s, lang } = useAuthStrings();
  const { data: openJobs } = useOpenJobsCount();
  const points = [s.brandPointPrivacy, s.brandPointFree, s.brandPointDirect];

  return (
    <aside className="hidden bg-primary-700 text-white lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <p className="text-3xl font-semibold tracking-tight">{s.brand}</p>

      <div className="max-w-lg">
        <h2 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">{s.brandHeadline}</h2>
        {/* The Hindi accent under the English headline; in Hindi the headline already says it. */}
        {lang !== 'hi' && (
          <p lang="hi" className="mt-4 text-2xl text-primary-100">
            {s.brandTagline}
          </p>
        )}
        {openJobs != null && (
          <p className="mt-10 border-l-4 border-primary-300 pl-4 text-2xl" data-testid="brand-live-jobs">
            {fillText(s.brandLiveJobs, { count: formatCount(openJobs, lang) })}
          </p>
        )}
      </div>

      <ul className="space-y-4 text-lg text-primary-50">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 flex-none text-primary-200" aria-hidden="true" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
};
