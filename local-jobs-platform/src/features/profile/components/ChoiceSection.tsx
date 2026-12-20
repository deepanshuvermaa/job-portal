import React from 'react';
import { Chip } from '../../../shared/ui';
import { SectionCard } from './SectionCard';

export interface ChoiceOption {
  value: string;
  label: string;
}

interface ChoiceSectionProps {
  id: string;
  title: string;
  hint?: string;
  options: readonly ChoiceOption[];
  /** Current choices; one entry at most unless `multiple`. */
  value: readonly string[];
  multiple?: boolean;
  /** With `multiple`, the most choices allowed; adding past it changes nothing and shows `limit.hit`. */
  limit?: { max: number; hint: string; hit: string };
  onChange: (next: string[]) => void;
  children?: React.ReactNode;
}

/** A card of chips: pick one (tap again to clear) or several. Saving is the caller's job. */
export const ChoiceSection: React.FC<ChoiceSectionProps> = ({ id, title, hint, options, value, multiple = false, limit, onChange, children }) => {
  const [limitHit, setLimitHit] = React.useState(false);
  const toggle = (option: string, on: boolean) => {
    if (!multiple) return onChange(on ? [option] : []);
    // A profile saved before the cap may hold more; removing always works, adding waits until it is under the cap.
    if (on && limit && value.length >= limit.max) return setLimitHit(true);
    setLimitHit(false);
    onChange(on ? [...value, option] : value.filter((v) => v !== option));
  };
  return (
    <SectionCard id={id} title={title} hint={hint}>
      <div role="group" aria-labelledby={`profile-${id}-title`} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Chip key={option.value} selected={value.includes(option.value)} onToggle={(on) => toggle(option.value, on)}>
            {option.label}
          </Chip>
        ))}
      </div>
      {multiple && limit && (
        <p role="status" className={`mt-2 text-base ${limitHit ? 'font-medium text-amber-800' : 'text-gray-700'}`}>
          {limitHit ? limit.hit : limit.hint}
        </p>
      )}
      {children}
    </SectionCard>
  );
};
