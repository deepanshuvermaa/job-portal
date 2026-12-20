import React from 'react';
import { Link } from 'react-router-dom';
import { Flag } from 'lucide-react';

/** The one-tap Report entry used on profiles and jobs (UX_PRINCIPLES rule 5). */
export const ReportLink: React.FC<{ to: string; label: string }> = ({ to, label }) => (
  <Link
    to={to}
    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-base font-semibold text-red-700 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
    data-testid="report-link"
  >
    <Flag className="h-4 w-4" aria-hidden="true" />
    {label}
  </Link>
);
