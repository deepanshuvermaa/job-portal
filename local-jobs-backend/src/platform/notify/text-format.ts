import type { Language } from './types';

const LOCALE: Record<Language, string> = { hi: 'hi-IN', en: 'en-IN' };

/**
 * "21 दिस॰, शाम 3:30" / "21 Dec, 3:30 pm" in IST: notification text is read on a phone, so a short absolute time.
 * Hindi readers say "शाम 6:30", not "6:30 pm", so Hindi uses the locale's own day periods (W-12).
 */
export function formatIst(iso: string, lang: Language): string {
  return new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    ...(lang === 'hi' ? { dayPeriod: 'short' as const } : { hour12: true }),
  }).format(new Date(iso));
}

/** Integer paise as rupees with Indian digit grouping, no decimals when whole. */
export function formatRupees(paise: number, lang: Language): string {
  const rupees = paise / 100;
  return `₹${new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: Number.isInteger(rupees) ? 0 : 2 }).format(rupees)}`;
}
