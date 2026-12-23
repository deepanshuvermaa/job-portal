import React from 'react';
import { cn } from '../lib/cn';
import { Field } from './Field';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
  /** A control inside the right end of the box, such as a mic button (at most 44px wide). */
  trailing?: React.ReactNode;
  fullWidth?: boolean;
}

export const Input: React.FC<InputProps> = ({ label, error, helperText, icon, trailing, fullWidth = true, className, id, ...props }) => (
  <Field id={id} label={label} error={error} helperText={helperText} required={props.required} fullWidth={fullWidth}>
    {(field) => (
      <div className="relative">
        {icon && (
          <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true">
            {icon}
          </div>
        )}
        <input
          id={field.id}
          aria-invalid={field.invalid || undefined}
          aria-describedby={field.describedBy}
          className={cn('input-field min-h-[48px]', icon && 'pl-10', trailing && 'pr-14', error && 'border-red-500 focus:ring-red-500', className)}
          {...props}
        />
        {trailing && <div className="absolute right-1 top-1/2 -translate-y-1/2">{trailing}</div>}
      </div>
    )}
  </Field>
);
