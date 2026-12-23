import type { JobCategory, Language } from '../../types';

export interface Place {
  slug: string;
  en: string;
  hi: string;
}

/** Cities the landing page shows as picture cards; each has an illustration of its own (city-art). */
export const FEATURED_CITIES: Place[] = [
  { slug: 'lucknow', en: 'Lucknow', hi: 'लखनऊ' },
  { slug: 'delhi', en: 'Delhi', hi: 'दिल्ली' },
  { slug: 'mumbai', en: 'Mumbai', hi: 'मुंबई' },
  { slug: 'bengaluru', en: 'Bengaluru', hi: 'बेंगलुरु' },
  { slug: 'hyderabad', en: 'Hyderabad', hi: 'हैदराबाद' },
  { slug: 'kolkata', en: 'Kolkata', hi: 'कोलकाता' },
  { slug: 'chennai', en: 'Chennai', hi: 'चेन्नई' },
  { slug: 'pune', en: 'Pune', hi: 'पुणे' },
  { slug: 'jaipur', en: 'Jaipur', hi: 'जयपुर' },
  { slug: 'indore', en: 'Indore', hi: 'इंदौर' },
  { slug: 'kanpur', en: 'Kanpur', hi: 'कानपुर' },
  { slug: 'chandigarh', en: 'Chandigarh', hi: 'चंडीगढ़' },
];

/** More large cities the footer links to (no illustration yet). */
export const MORE_CITIES: Place[] = [
  { slug: 'ahmedabad', en: 'Ahmedabad', hi: 'अहमदाबाद' },
  { slug: 'patna', en: 'Patna', hi: 'पटना' },
  { slug: 'bhopal', en: 'Bhopal', hi: 'भोपाल' },
  { slug: 'nagpur', en: 'Nagpur', hi: 'नागपुर' },
  { slug: 'surat', en: 'Surat', hi: 'सूरत' },
  { slug: 'noida', en: 'Noida', hi: 'नोएडा' },
  { slug: 'gurugram', en: 'Gurugram', hi: 'गुरुग्राम' },
  { slug: 'varanasi', en: 'Varanasi', hi: 'वाराणसी' },
];

/** City × work searches the footer links to, one per featured city. */
export const POPULAR_SEARCHES: { kind: JobCategory; city: Place }[] = (
  [
    ['driver', 'delhi'],
    ['delivery', 'mumbai'],
    ['helper', 'lucknow'],
    ['cook', 'bengaluru'],
    ['security', 'pune'],
    ['sales', 'hyderabad'],
    ['electrician', 'jaipur'],
    ['factory-worker', 'kanpur'],
    ['waiter', 'chennai'],
    ['plumber', 'kolkata'],
    ['mechanic', 'indore'],
    ['cleaner', 'chandigarh'],
  ] as const
).map(([kind, slug]) => ({ kind, city: FEATURED_CITIES.find((c) => c.slug === slug)! }));

export const placeName = (place: Place, lang: Language) => place[lang];

/** The other cities with an illustration: the footer's picture strip, so it does not repeat the landing page's cards. */
export const ART_STRIP_CITIES: Place[] = [
  { slug: 'kochi', en: 'Kochi', hi: 'कोच्चि' },
  { slug: 'jodhpur', en: 'Jodhpur', hi: 'जोधपुर' },
  { slug: 'gangtok', en: 'Gangtok', hi: 'गंगटोक' },
  { slug: 'leh', en: 'Leh', hi: 'लेह' },
  { slug: 'shillong', en: 'Shillong', hi: 'शिलांग' },
  { slug: 'thiruvananthapuram', en: 'Thiruvananthapuram', hi: 'तिरुवनंतपुरम' },
  { slug: 'alappuzha', en: 'Alappuzha', hi: 'अलप्पुझा' },
  { slug: 'kohima', en: 'Kohima', hi: 'कोहिमा' },
  { slug: 'aizawl', en: 'Aizawl', hi: 'आइज़ोल' },
  { slug: 'kollam', en: 'Kollam', hi: 'कोल्लम' },
  { slug: 'itanagar', en: 'Itanagar', hi: 'ईटानगर' },
];
