/**
 * The preset reasons an admin gives when rejecting a profile or a job. The code is what is stored and
 * sent; the person affected reads it in their own language, never in the admin's (CONTRACTS A22).
 */
export const REJECTION_REASONS = [
  'docs_unclear',
  'details_mismatch',
  'looks_like_scam',
  'asks_for_money',
  'duplicate',
  'policy_violation',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

const TEXT: Record<RejectionReason, { en: string; hi: string }> = {
  docs_unclear: { en: 'The documents are not clear', hi: 'दस्तावेज़ साफ़ नहीं हैं' },
  details_mismatch: { en: 'The details do not match the documents', hi: 'जानकारी दस्तावेज़ों से मेल नहीं खाती' },
  looks_like_scam: { en: 'It looks like a scam', hi: 'यह धोखाधड़ी जैसा लगता है' },
  asks_for_money: { en: 'It asks candidates for money', hi: 'इसमें उम्मीदवारों से पैसे माँगे गए हैं' },
  duplicate: { en: 'It already exists', hi: 'यह पहले से मौजूद है' },
  policy_violation: { en: 'It breaks our posting rules', hi: 'यह हमारे नियमों के खिलाफ़ है' },
};

/** The preset in the person's language, followed by the admin's note when there is one; null when there is neither. */
export function rejectionText(code: string | null | undefined, note: string | null | undefined, lang: 'en' | 'hi'): string | null {
  const preset = code && Object.prototype.hasOwnProperty.call(TEXT, code) ? TEXT[code as RejectionReason][lang] : null;
  const extra = note?.trim() || null;
  if (preset && extra) return `${preset}${lang === 'hi' ? '।' : '.'} ${extra}`;
  return preset ?? extra;
}
