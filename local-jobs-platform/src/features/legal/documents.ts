/** The legal pages and their sections. Text lives in strings.*.ts under `legal.<doc>.<section>`. */
export const LEGAL_DOCS = {
  terms: ['about', 'accounts', 'workers', 'employers', 'credits', 'jobs', 'safety', 'changes', 'contact'],
  privacy: ['collect', 'use', 'share', 'documents', 'notify', 'device', 'keep', 'rights', 'contact'],
  refund: ['credits', 'failed', 'noshow', 'plans', 'money'],
  grievance: ['officer', 'how', 'scam', 'rights', 'times'],
  /** Razorpay's website review asks for a public contact page with an address, phone and email. */
  contact: ['business', 'support', 'complaints'],
} as const;

export type LegalDoc = keyof typeof LEGAL_DOCS;

/** Public routes of the legal pages: linked from each other and from the Account screen. */
export const LEGAL_PATH: Record<LegalDoc, string> = {
  terms: '/terms',
  privacy: '/privacy',
  refund: '/refund-policy',
  grievance: '/grievance',
  contact: '/contact',
};

export const LEGAL_TITLE: Record<LegalDoc, string> = {
  terms: 'legal.termsTitle',
  privacy: 'legal.privacyTitle',
  refund: 'legal.refundTitle',
  grievance: 'legal.grievanceTitle',
  contact: 'legal.contactTitle',
};

/** Shown on every page and sent as `terms_version` when a user accepts; the server's current version must match. */
export const LEGAL_VERSION = '2026-12-draft';
