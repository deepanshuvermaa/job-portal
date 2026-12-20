import React, { useState } from 'react';
import { cn } from '../../../shared/lib/cn';

export const OTP_LENGTH = 6;

interface OtpInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (raw: string) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}

/**
 * Six visual boxes backed by ONE real input (`autocomplete="one-time-code"`), so SMS
 * autofill, paste and screen readers all see a normal text field. The input is laid
 * transparently over the boxes; the boxes are decorative (aria-hidden).
 */
export const OtpInput: React.FC<OtpInputProps> = ({ id, label, value, onChange, invalid, describedBy, disabled }) => {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, OTP_LENGTH - 1);

  const keepCaretAtEnd = (e: React.SyntheticEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const end = el.value.length;
    if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="grid grid-cols-6 gap-2 sm:gap-3" aria-hidden="true">
        {Array.from({ length: OTP_LENGTH }, (_, i) => {
          const digit = value[i];
          const isActive = focused && i === active && value.length < OTP_LENGTH;
          return (
            <div
              key={i}
              className={cn(
                'flex h-14 items-center justify-center rounded-xl border-2 bg-white text-2xl font-semibold tabular-nums text-gray-900 transition-colors',
                invalid
                  ? 'border-red-500 bg-red-50'
                  : isActive
                    ? 'border-primary-600 ring-4 ring-primary-100'
                    : digit
                      ? 'border-gray-400'
                      : 'border-gray-200',
                disabled && 'opacity-60'
              )}
            >
              {digit ?? (isActive ? <span className="h-7 w-0.5 rounded bg-primary-600 motion-safe:animate-pulse" /> : null)}
            </div>
          );
        })}
      </div>
      <input
        id={id}
        name="otp"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => {
          setFocused(true);
          keepCaretAtEnd(e);
        }}
        onBlur={() => setFocused(false)}
        onSelect={keepCaretAtEnd}
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-base text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent"
      />
    </div>
  );
};
