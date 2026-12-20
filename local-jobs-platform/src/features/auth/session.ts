import { parseIntent, safeNext, type Intent } from './redirect';

/**
 * Onboarding state that must survive the phone → OTP → role → profile hops (and a page
 * refresh), kept in sessionStorage so it dies with the tab. No Firebase or backend token
 * is ever stored here: signup asks Firebase for a fresh ID token at submit time.
 */

const KEY = 'lj.auth.onboarding';

export interface Onboarding {
  /** 10-digit number that passed OTP but has no account yet. */
  phone?: string;
  intent?: Intent;
  next?: string;
  whatsappOptIn?: boolean;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readOnboarding(): Onboarding {
  const store = storage();
  if (!store) return {};
  try {
    const raw = store.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Onboarding = {};
    if (typeof parsed.phone === 'string' && /^[6-9]\d{9}$/.test(parsed.phone)) out.phone = parsed.phone;
    const intent = parseIntent(parsed.intent as string | undefined);
    if (intent) out.intent = intent;
    const next = safeNext(parsed.next as string | undefined);
    if (next) out.next = next;
    if (typeof parsed.whatsappOptIn === 'boolean') out.whatsappOptIn = parsed.whatsappOptIn;
    return out;
  } catch {
    return {};
  }
}

export function updateOnboarding(patch: Partial<Onboarding>): Onboarding {
  const merged: Onboarding = { ...readOnboarding(), ...patch };
  for (const k of Object.keys(merged) as (keyof Onboarding)[]) {
    if (merged[k] === undefined || merged[k] === null) delete merged[k];
  }
  try {
    storage()?.setItem(KEY, JSON.stringify(merged));
  } catch {
    // Private mode / quota: the flow still works within the page.
  }
  return merged;
}

export function clearOnboarding(): void {
  try {
    storage()?.removeItem(KEY);
  } catch {
    // ignore
  }
}
