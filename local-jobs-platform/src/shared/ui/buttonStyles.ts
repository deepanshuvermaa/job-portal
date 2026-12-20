import { cn } from '../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
/** `xl` is for the single primary action in the thumb zone. */
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary-600 text-white hover:bg-primary-700 focus-visible:ring-primary-500',
  secondary: 'bg-white text-primary-700 border-2 border-primary-600 hover:bg-primary-50 focus-visible:ring-primary-500',
  outline: 'bg-white text-gray-800 border-2 border-gray-300 hover:bg-gray-50 focus-visible:ring-gray-500',
  ghost: 'bg-transparent text-gray-800 hover:bg-gray-100 focus-visible:ring-gray-500',
  danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500',
};

// Every size meets the 44 px tap-target minimum (UX_PRINCIPLES rule 8).
const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] px-4 py-2 text-base gap-1.5 rounded-lg',
  md: 'min-h-[48px] px-6 py-3 text-base gap-2 rounded-lg',
  lg: 'min-h-[56px] px-8 py-4 text-lg gap-2 rounded-lg',
  xl: 'h-14 px-8 text-lg gap-2 rounded-xl',
};

/** The classes shared by Button and ButtonLink, so a link that looks like a button really is one. */
export const buttonClasses = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}) =>
  cn(
    'inline-flex items-center justify-center font-semibold transition-colors',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
    VARIANTS[variant],
    SIZES[size],
    fullWidth && 'w-full'
  );
