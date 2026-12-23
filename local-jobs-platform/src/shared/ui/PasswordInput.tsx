import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../lib/cn';
import { PASSWORD_MAX_LENGTH } from '../lib/password';
import { Field } from './Field';

export interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  error?: string;
  helperText?: string;
  /** Name of the eye button ("Show password"), in the page's language; aria-pressed says whether it is on. */
  toggleLabel: string;
}

/** A password box with an eye button, so someone typing on a phone can check what they typed. */
export const PasswordInput: React.FC<PasswordInputProps> = ({ label, error, helperText, toggleLabel, className, id, ...props }) => {
  const [visible, setVisible] = useState(false);
  return (
    <Field id={id} label={label} error={error} helperText={helperText} required={props.required}>
      {(field) => (
        <div className="relative">
          <input
            id={field.id}
            type={visible ? 'text' : 'password'}
            maxLength={PASSWORD_MAX_LENGTH}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={field.invalid || undefined}
            aria-describedby={field.describedBy}
            className={cn('input-field min-h-[48px] pr-14', error && 'border-red-500 focus:ring-red-500', className)}
            {...props}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={toggleLabel}
            aria-pressed={visible}
            aria-controls={field.id}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-gray-600 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
          >
            {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      )}
    </Field>
  );
};
