import React from 'react';
import { cn } from '../../../shared/lib/cn';
import type { CreditPack } from '../api';
import { PackSummary } from './PackSummary';

export const PackOption: React.FC<{ pack: CreditPack; checked: boolean; best: boolean; onSelect: () => void }> = ({
  pack,
  checked,
  best,
  onSelect,
}) => {
  return (
    <label
      className={cn(
        'relative flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 bg-white p-4 min-h-[64px]',
        'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-500',
        checked ? 'border-primary-600 bg-primary-50' : 'border-gray-200'
      )}
    >
      <input type="radio" name="credit-pack" className="sr-only" checked={checked} onChange={onSelect} />
      <PackSummary pack={pack} best={best} />
    </label>
  );
};
