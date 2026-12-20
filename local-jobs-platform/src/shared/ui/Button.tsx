import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/cn';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './buttonStyles';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: React.Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  /** `xl` is for the single primary action in the thumb zone. */
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  /** Shown before the label; replaced by a spinner while loading. */
  icon?: React.ReactNode;
  children: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  icon,
  children,
  className,
  disabled,
  ...props
}) => (
  <button
    className={cn(
      buttonClasses({ variant, size, fullWidth }),
      // Legible rather than faded; a loading button keeps its colour so the action stays recognisable.
      disabled && !loading && 'bg-gray-200 text-gray-600 border-gray-200 hover:bg-gray-200 cursor-not-allowed',
      loading && 'cursor-wait',
      className
    )}
    data-variant={variant}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    {...props}
  >
    {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : icon}
    {children}
  </button>
);
