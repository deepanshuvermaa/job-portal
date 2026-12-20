import React from 'react';
import { cn } from '../lib/cn';
import { Field } from './Field';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Textarea: React.FC<TextareaProps> = ({ label, error, helperText, className, id, rows = 3, ...props }) => (
  <Field id={id} label={label} error={error} helperText={helperText} required={props.required}>
    {(field) => (
      <textarea
        id={field.id}
        rows={rows}
        aria-invalid={field.invalid || undefined}
        aria-describedby={field.describedBy}
        className={cn('input-field text-base resize-y', error && 'border-red-500 focus:ring-red-500', className)}
        {...props}
      />
    )}
  </Field>
);
