import React from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '../lib/cn';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './buttonStyles';

export interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Shown before the label. */
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Navigation that looks like a Button. Use it instead of `<Button onClick={() => navigate(to)}>`:
 * a real link can be long-pressed, opened in a new tab and is announced as a link.
 */
export const ButtonLink: React.FC<ButtonLinkProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  icon,
  children,
  className,
  ...props
}) => (
  <Link className={cn(buttonClasses({ variant, size, fullWidth }), className)} data-variant={variant} {...props}>
    {icon}
    {children}
  </Link>
);
