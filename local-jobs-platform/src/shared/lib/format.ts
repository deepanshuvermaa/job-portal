import type { Language } from '../../types';

/** The single home for number, money, distance and date formatting (ARCHITECTURE §3). */

const locale = (lang: Language) => (lang === 'hi' ? 'hi-IN' : 'en-IN');

/** "₹12,000" with Indian digit grouping (1,00,000). */
export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export type PayPeriod = 'monthly' | 'daily' | 'hourly' | 'weekly' | 'per-delivery';

const PERIOD_LABEL: Record<PayPeriod, { en: string; hi: string }> = {
  monthly: { en: 'month', hi: 'महीना' },
  daily: { en: 'day', hi: 'दिन' },
  hourly: { en: 'hour', hi: 'घंटा' },
  weekly: { en: 'week', hi: 'हफ़्ता' },
  'per-delivery': { en: 'delivery', hi: 'डिलीवरी' },
};

const isPeriod = (value: string): value is PayPeriod => value in PERIOD_LABEL;

/**
 * "₹12,000–15,000 / month" or "₹12,000–15,000 / महीना".
 * Unknown periods fall back to monthly, which is what the backend defaults to.
 */
export function formatSalary(
  min: number | null | undefined,
  max: number | null | undefined,
  period: string | null | undefined,
  lang: Language
): string {
  const per = PERIOD_LABEL[period && isPeriod(period) ? period : 'monthly'][lang];
  const group = (n: number) => Math.round(n).toLocaleString('en-IN');
  if (min && max && min !== max) return `₹${group(min)}–${group(max)} / ${per}`;
  if (min || max) {
    const only = (min || max) as number;
    if (min && max) return `₹${group(only)} / ${per}`;
    if (min) return `₹${group(only)}+ / ${per}`;
    return lang === 'hi' ? `₹${group(only)} तक / ${per}` : `Up to ₹${group(only)} / ${per}`;
  }
  return lang === 'hi' ? 'बातचीत से तय' : 'Negotiable';
}

/** "3 km away" or "3 किमी दूर"; metres below 1 km. */
export function formatDistance(km: number, lang: Language): string {
  if (km < 1) {
    const m = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return lang === 'hi' ? `${m} मीटर दूर` : `${m} m away`;
  }
  const value = km < 10 ? Math.round(km * 10) / 10 : Math.round(km);
  return lang === 'hi' ? `${value} किमी दूर` : `${value} km away`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "2 days ago", "2 दिन पहले", "yesterday", "कल" (relative to `now`). */
export function formatRelativeTime(value: string | number | Date, lang: Language, now: Date = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return lang === 'hi' ? 'अभी' : 'just now';
}

/** "19 Dec 2026" or "19 दिस॰ 2026". */
export function formatDate(value: string | number | Date, lang: Language): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "11:30 am", or in Hindi the way it is said: "शाम 6:30" (W-12). */
export function formatTime(value: string | number | Date, lang: Language): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit', ...(lang === 'hi' ? { dayPeriod: 'short' as const } : {}) });
}
