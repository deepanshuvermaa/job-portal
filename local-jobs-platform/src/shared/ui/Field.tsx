import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../lib/cn';

export interface FieldIds {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}

interface FieldProps {
  id?: string;
  label?: string;
  error?: string;
  helperText?: string;
  required?: boolean;
  fullWidth?: boolean;
  children: (ids: FieldIds) => React.ReactNode;
}

/**
 * Label, hint and error wiring shared by Input and Select, so every control is announced correctly.
 * Errors look like the auth screens' AuthAlert (alert icon + red text): one error style app-wide.
 */
export const Field: React.FC<FieldProps> = ({ id, label, error, helperText, required, fullWidth = true, children }) => {
  const autoId = useId();
  const controlId = id ?? autoId;
  const errorId = `${controlId}-error`;
  const hintId = `${controlId}-hint`;
  const describedBy = error ? errorId : helperText ? hintId : undefined;

  return (
    <div className={cn('flex flex-col gap-1', fullWidth && 'w-full')}>
      {label && (
        <label htmlFor={controlId} className="text-base font-semibold text-gray-800">
          {label}
          {required && (
            <span className="text-red-600 ml-1" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children({ id: controlId, describedBy, invalid: Boolean(error) })}
      {error && (
        <p id={errorId} role="alert" className="flex items-start gap-2 text-base text-red-700">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-none" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {helperText && !error && (
        <span id={hintId} className="text-base text-gray-600">
          {helperText}
        </span>
      )}
    </div>
  );
};
