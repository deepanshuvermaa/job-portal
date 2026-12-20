import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../../shared/lib/cn';
import { useAuthStrings } from '../strings';
import { BrandPanel } from './BrandPanel';
import { LanguageToggle } from './LanguageToggle';

/**
 * Auth page shell (plan §4 layout): mobile is a single column with a compact header
 * (wordmark left, language toggle right); desktop is a 50/50 split with the brand panel.
 * Children own the content column, max 400 px wide.
 */
export const AuthLayout: React.FC<{ children: React.ReactNode; brand?: boolean }> = ({
  children,
  brand = true,
}) => {
  const { s, lang } = useAuthStrings();
  return (
    <div lang={lang} className={cn('min-h-[100dvh] bg-white text-gray-900', brand && 'lg:grid lg:grid-cols-2')}>
      {brand && <BrandPanel />}
      <div className="flex min-h-[100dvh] flex-col">
        <header className="flex items-center justify-between gap-4 px-5 py-3 sm:px-8 lg:px-12 lg:py-6">
          <Link
            to="/"
            className={cn(
              'inline-flex min-h-11 items-center rounded-lg text-2xl font-semibold tracking-tight text-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-200',
              brand && 'lg:invisible'
            )}
          >
            {s.brand}
          </Link>
          <LanguageToggle />
        </header>
        <main className="flex flex-1 flex-col px-5 sm:px-8 lg:justify-center lg:px-12 lg:pb-16">
          <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col lg:flex-none">{children}</div>
        </main>
      </div>
    </div>
  );
};

/**
 * Holds the primary action. On mobile it sticks to the bottom of the screen and rides
 * above the on-screen keyboard (`keyboardInset`); on desktop it sits in the flow.
 */
export const StickyActions: React.FC<{ children: React.ReactNode; keyboardInset?: number }> = ({
  children,
  keyboardInset = 0,
}) => (
  <div
    style={keyboardInset ? { bottom: keyboardInset } : undefined}
    className="sticky bottom-0 z-10 -mx-5 mt-auto border-t border-gray-100 bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:mt-8 lg:border-0 lg:p-0"
  >
    {children}
  </div>
);
