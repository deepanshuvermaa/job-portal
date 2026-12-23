import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../shared/lib/cn';
import { formatMobile, normalizeMobileInput } from '../phone';
import { AuthAlert } from './ui';

interface PhoneFieldProps {
  id: string;
  label: string;
  placeholder: string;
  /** National digits only (max 10). */
  value: string;
  onChange: (digits: string) => void;
  onBlur?: () => void;
  /** Already-translated error text. */
  error?: string | null;
  autoFocus?: boolean;
}

/**
 * Indian mobile field: fixed +91 prefix, numeric keypad, shows "98765 43210" while keeping
 * the caret where the user is typing. Paste/autofill of "+91…" or "0…" is normalised.
 */
export const PhoneField: React.FC<PhoneFieldProps> = ({
  id,
  label,
  placeholder,
  value,
  onChange,
  onBlur,
  error,
  autoFocus,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const caretDigits = useRef<number | null>(null);
  const display = formatMobile(value);
  const errorId = `${id}-error`;

  useLayoutEffect(() => {
    const el = inputRef.current;
    const n = caretDigits.current;
    caretDigits.current = null;
    if (!el || n === null || document.activeElement !== el) return;
    const pos = n <= 5 ? n : n + 1;
    el.setSelectionRange(pos, pos);
  }, [display]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    caretDigits.current = Math.min(raw.slice(0, caret).replace(/\D/g, '').length, 10);
    onChange(normalizeMobileInput(raw));
  };

  return (
    <div>
      <label htmlFor={id} className="block text-base font-semibold text-gray-800">
        {label}
      </label>
      <div
        className={cn(
          'mt-2 flex h-14 items-stretch overflow-hidden rounded-xl border bg-white transition-colors focus-within:ring-4',
          error
            ? 'border-red-500 focus-within:ring-red-100'
            : 'border-gray-300 focus-within:border-primary-600 focus-within:ring-primary-100'
        )}
      >
        <span className="flex items-center border-r border-gray-200 bg-gray-50 px-4 text-xl font-medium tabular-nums text-gray-700">
          +91
        </span>
        <input
          ref={inputRef}
          id={id}
          name="phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={display}
          onChange={handleChange}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="min-w-0 flex-1 bg-transparent px-4 text-[1.375rem] font-semibold tabular-nums tracking-wide text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400"
        />
      </div>
      {error && <AuthAlert id={errorId}>{error}</AuthAlert>}
    </div>
  );
};
