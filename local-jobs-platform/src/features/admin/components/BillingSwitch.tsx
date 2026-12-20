import React, { useId } from 'react';
import { cn } from '../../../shared/lib/cn';

interface BillingSwitchProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  stateLabel: string;
  disabled?: boolean;
}

/** A labelled on/off switch with a 44 px target; the state is also written out, so colour is never the only signal. */
export const BillingSwitch: React.FC<BillingSwitchProps> = ({ label, hint, checked, onChange, stateLabel, disabled }) => {
  const labelId = useId();
  return (
  <div className="flex items-start justify-between gap-4">
    <div className="min-w-0">
      <p id={labelId} className="text-base font-semibold text-gray-900">{label}</p>
      <p className="mt-1 text-base text-gray-700">{hint}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-2 rounded-full px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-50"
    >
      <span className={cn('relative h-7 w-12 rounded-full transition-colors', checked ? 'bg-primary-600' : 'bg-gray-400')}>
        <span className={cn('absolute top-1 h-5 w-5 rounded-full bg-white transition-all', checked ? 'left-6' : 'left-1')} />
      </span>
      <span className="w-12 text-left text-base font-semibold text-gray-900">{stateLabel}</span>
    </button>
  </div>
  );
};
