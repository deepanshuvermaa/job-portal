import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../lib/cn';

export interface ChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'onToggle'> {
  selected: boolean;
  onToggle: (next: boolean) => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/** A toggle chip for picking options instead of typing (job type, skills, filters). */
export const Chip: React.FC<ChipProps> = ({ selected, onToggle, icon, children, className, type = 'button', ...props }) => (
  <button
    type={type}
    aria-pressed={selected}
    onClick={() => onToggle(!selected)}
    className={cn(
      'inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full border text-base font-medium transition-colors',
      'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-1',
      'disabled:opacity-50 disabled:cursor-not-allowed',
      selected
        ? 'bg-primary-50 border-primary-600 text-primary-800'
        : 'bg-white border-gray-300 text-gray-800 hover:bg-gray-50',
      className
    )}
    {...props}
  >
    {selected ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : icon}
    {children}
  </button>
);
