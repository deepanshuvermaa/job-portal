import React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../../../shared/lib/cn';

/** Shared-Button ghost restyled as a text action with a 48 px tap target (cn merges, so these win). */
export const TEXT_ACTION_CLASS =
  'min-h-12 gap-2 rounded-xl px-2 py-0 text-base text-primary-700 hover:bg-primary-50 focus-visible:ring-primary-500';

/**
 * Inline auth error (role="alert"). Callers pass already-translated text from the errors
 * map, never raw backend or Firebase messages.
 */
export const AuthAlert: React.FC<{ id?: string; children: React.ReactNode; banner?: boolean }> = ({
  id,
  children,
  banner = false,
}) => (
  <p
    id={id}
    role="alert"
    className={cn(
      'flex items-start gap-2 text-base',
      banner ? 'mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800' : 'mt-2 text-red-700'
    )}
  >
    <AlertCircle className="mt-0.5 h-5 w-5 flex-none" aria-hidden="true" />
    <span>{children}</span>
  </p>
);
