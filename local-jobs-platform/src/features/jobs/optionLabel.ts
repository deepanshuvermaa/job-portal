import type { Language } from '../../types';
import { JOB_CATEGORIES } from '../../utils/constants';

type Option = { value: string; label: string; labelHi: string };

/** The label for a stored option value in the user's language; unknown values are shown as stored. */
export function optionLabel(list: Option[], value: unknown, lang: Language): string | null {
  if (typeof value !== 'string' || !value) return null;
  const match = list.find((item) => item.value === value);
  if (!match) return value;
  return lang === 'hi' ? match.labelHi : match.label;
}

/**
 * The label for a job's type (its category) in the user's language, so a Hindi screen never shows "Delivery".
 * Older jobs stored the English label ("Factory Worker") instead of the value, so both are matched.
 */
export function jobTypeLabel(value: unknown, lang: Language): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const wanted = value.trim().toLowerCase();
  const match = JOB_CATEGORIES.find((c) => c.value === wanted || c.label.toLowerCase() === wanted);
  if (!match) return value;
  return lang === 'hi' ? match.labelHi : match.label;
}
