import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ProfileKind } from './api';

export const profileEditPath = (kind: ProfileKind, field?: string) =>
  `/${kind}/profile/edit${field ? `?field=${encodeURIComponent(field)}` : ''}`;

/** Scrolls to the section that fills a completion key and puts focus on its first control. */
export function goToField(key: string): void {
  const target = document.getElementById(`profile-${key}`);
  if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const control = target.matches('input, textarea, select, button') ? target : target.querySelector<HTMLElement>('input, textarea, select, button');
  control?.focus({ preventScroll: true });
}

/** Opens the screen at `?field=<key>`, once the form is on the page. This is how the dashboard card deep-links. */
export function useGoToRequestedField(ready: boolean): void {
  const [params] = useSearchParams();
  const done = useRef(false);
  const field = params.get('field');
  useEffect(() => {
    if (!ready || !field || done.current) return;
    done.current = true;
    goToField(field);
  }, [ready, field]);
}
