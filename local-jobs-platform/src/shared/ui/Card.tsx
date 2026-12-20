import React from 'react';
import { cn } from '../lib/cn';

export interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  hoverable?: boolean;
}

export const Card: React.FC<CardProps> = ({ children, className, onClick, hoverable = false }) => {
  const interactive = Boolean(onClick);
  return (
    <div
      className={cn(
        'card',
        hoverable && 'hover:shadow-md hover:border-primary-300 cursor-pointer',
        interactive && 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
        className
      )}
      onClick={onClick}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
};
