/**
 * The words on SEO pages, in English and Hindi. Plain text only (the HTML injector escapes it); numbers use Indian
 * grouping; dates are today in IST. Both languages state the same facts.
 */
import { istDate } from '../../domain/ist';
import type { Lang } from './paths';

type Words = Record<Lang, string>;

/** The 12 kinds of work (job_type keys, labels as the web app's JOB_CATEGORIES), then the two pseudo-categories. */
const LABELS: Record<string, Words> = {
  delivery: { en: 'Delivery', hi: 'डिलीवरी' },
  driver: { en: 'Driver', hi: 'ड्राइवर' },
  helper: { en: 'Helper', hi: 'हेल्पर' },
  mechanic: { en: 'Mechanic', hi: 'मैकेनिक' },
  electrician: { en: 'Electrician', hi: 'इलेक्ट्रीशियन' },
  plumber: { en: 'Plumber', hi: 'प्लंबर' },
  cook: { en: 'Cook', hi: 'रसोइया' },
  waiter: { en: 'Waiter', hi: 'वेटर' },
  cleaner: { en: 'Cleaner', hi: 'सफाई कर्मचारी' },
  security: { en: 'Security', hi: 'सिक्योरिटी गार्ड' },
  sales: { en: 'Sales', hi: 'सेल्स' },
  'factory-worker': { en: 'Factory Worker', hi: 'फैक्ट्री वर्कर' },
  'part-time': { en: 'Part-time', hi: 'पार्ट टाइम' },
  fresher: { en: 'Fresher', hi: 'फ्रेशर' },
};
export const CATEGORIES = Object.keys(LABELS);
export const KINDS_OF_WORK = CATEGORIES.slice(0, 12);
const CATEGORY_SET = new Set(CATEGORIES);
const WORK_SET = new Set(KINDS_OF_WORK);
export const isCategory = (key: string) => CATEGORY_SET.has(key);
export const isKindOfWork = (key: string) => WORK_SET.has(key);

export interface Place {
  name: string;
  name_hi: string | null;
}
/** What a listing page covers: a category, a city or both. */
export interface Scope {
  category?: string;
  city?: Place;
}

const pick = (lang: Lang, en: string, hi: string) => (lang === 'hi' ? hi : en);
export const cityName = (lang: Lang, city: Place) => (lang === 'hi' ? city.name_hi ?? city.name : city.name);

const NUMBER = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const formatNumber = (n: number) => NUMBER.format(n);
const rupees = (n: number) => `₹${formatNumber(n)}`;

const MONTHS: Record<Lang, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
};
/** "22 Dec 2026" / "22 दिसंबर 2026", today in India. */
export function today(lang: Lang, now = new Date()): string {
  const [year, month, day] = istDate(now).split('-').map(Number);
  return `${day} ${MONTHS[lang][month - 1]} ${year}`;
}

const TITLE_MAX = 65;
/** The first title that fits a search result, else the last (shortest) one. */
const fit = (...titles: string[]) => titles.find(title => title.length <= TITLE_MAX) ?? titles[titles.length - 1];

/**
 * "12 Driver Jobs in Lucknow" / "लखनऊ में 12 ड्राइवर की नौकरियाँ". No number when `count` is 0, so it doubles as a
 * link label; `india` names India when there is no city (the all-India page's H1).
 */
export function heading(lang: Lang, { category, city }: Scope, count = 0, india = false): string {
  const n = count > 0 ? `${formatNumber(count)} ` : '';
  const kind = category ? LABELS[category][lang] : '';
  if (lang === 'hi') {
    const where = city ? `${cityName('hi', city)} में ` : india ? 'भारत में ' : '';
    return `${where}${n}${kind ? `${kind} की ` : ''}${count === 1 ? 'नौकरी' : 'नौकरियाँ'}`;
  }
  const where = city ? ` in ${city.name}` : india ? ' in India' : '';
  return `${n}${kind ? `${kind} ` : ''}${count === 1 ? 'Job' : 'Jobs'}${where}`;
}

export const home = (lang: Lang) => pick(lang, 'Home', 'होम');

export function listingTitle(lang: Lang, scope: Scope, h1: string): string {
  const tail =
    scope.category || !scope.city
      ? pick(lang, 'Apply Now', 'अभी आवेदन करें')
      : pick(lang, `Latest Job Vacancies in ${scope.city.name}`, `${cityName('hi', scope.city)} में नई नौकरियाँ`);
  return fit(`${h1} – ${tail} | LocalJobs`, `${h1} | LocalJobs`);
}

const PERKS: Words = {
  en: '✓ Free for job seekers ✓ Employers call you directly ✓ Apply with your mobile number.',
  hi: '✓ काम ढूँढने वालों के लिए मुफ़्त ✓ मालिक सीधे आपको कॉल करते हैं ✓ मोबाइल नंबर से आवेदन।',
};

export function listingDescription(lang: Lang, scope: Scope, total: number, now = new Date()): string {
  const date = today(lang, now);
  if (lang === 'hi') {
    const what = heading('hi', scope, total, true);
    return scope.category ? `${date} – ${what}। ${PERKS.hi}` : `${date} – ${what}: ड्राइवर, डिलीवरी, हेल्पर, रसोइया और भी। ${PERKS.hi}`;
  }
  const kind = scope.category ? `${LABELS[scope.category].en.toLowerCase()} ` : '';
  const count = total > 0 ? `${formatNumber(total)} open ${kind}${total === 1 ? 'job' : 'jobs'}` : `Open ${kind}jobs`;
  const where = scope.city ? scope.city.name : 'India';
  return scope.category
    ? `${date} – ${count} in ${where}. ${PERKS.en}`
    : `${date} – ${count} in ${where}: driver, delivery, helper, cook and more. ${PERKS.en}`;
}

/** What the FAQ is built from: the page's jobs, counted (pay over monthly-salary jobs only). */
export interface Facts {
  total: number;
  freshers: number;
  part_time: number;
  verified: number;
  monthly: number;
  pay_p25: number | null;
  pay_p75: number | null;
  pay_max: number | null;
  employers: string[];
}

/** "A", "A and B", "A, B and C". */
const listOf = (names: string[], and: string) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}` : names[0];
const round100 = (n: number) => Math.round(n / 100) * 100;
const MIN_PAY_SAMPLE = 3;

/** Up to 7 questions; an item whose fact is missing (or zero) is left out. */
export function faq(lang: Lang, scope: Scope, facts: Facts): { q: string; a: string }[] {
  const { category, city } = scope;
  const enScope = `${category ? `${LABELS[category].en.toLowerCase()} ` : ''}jobs in ${city ? city.name : 'India'}`;
  const hiScope = `${city ? cityName('hi', city) : 'भारत'} में ${category ? `${LABELS[category].hi} की ` : ''}नौकरियों`;
  const n = formatNumber(facts.total);
  const items: { q: string; a: string }[] = [];
  const add = (q: Words, a: Words) => items.push({ q: q[lang], a: a[lang] });

  if (facts.monthly >= MIN_PAY_SAMPLE && facts.pay_p25 !== null && facts.pay_p75 !== null && facts.pay_max !== null) {
    const [low, high, max] = [round100(facts.pay_p25), round100(facts.pay_p75), facts.pay_max].map(rupees);
    add(
      { en: `How much do ${enScope} pay?`, hi: `${hiScope} में कितनी तनख्वाह मिलती है?` },
      {
        en: `Most ${enScope} pay between ${low} and ${high} a month; the highest listed now is ${max}.`,
        hi: `ज़्यादातर नौकरियों में ${low} से ${high} महीना मिलता है; अभी सबसे ज़्यादा ${max} महीना है।`,
      },
    );
  }
  if (facts.employers.length > 0) {
    const many = facts.employers.length > 1;
    add(
      { en: `Who is hiring for ${enScope}?`, hi: `${hiScope} के लिए कौन भर्ती कर रहा है?` },
      {
        en: `${listOf(facts.employers, 'and')} ${many ? 'are' : 'is'} hiring now.`,
        hi: `${listOf(facts.employers, 'और')} अभी भर्ती कर ${many ? 'रहे हैं' : 'रहा है'}।`,
      },
    );
  }
  if (facts.freshers > 0 && category !== 'fresher') {
    const f = formatNumber(facts.freshers);
    add(
      { en: `Can freshers apply for ${enScope}?`, hi: `क्या फ्रेशर्स ${hiScope} के लिए आवेदन कर सकते हैं?` },
      {
        en: `Yes. ${f} of these ${n} jobs ${facts.freshers === 1 ? 'needs' : 'need'} no experience.`,
        hi: `हाँ। इन ${n} नौकरियों में से ${f} में अनुभव ज़रूरी नहीं है।`,
      },
    );
  }
  if (facts.part_time > 0 && category !== 'part-time') {
    const p = formatNumber(facts.part_time);
    const one = facts.part_time === 1;
    add(
      { en: `Are there part-time ${enScope}?`, hi: `क्या ${hiScope} में पार्ट टाइम काम है?` },
      {
        en: `Yes. ${p} of these ${n} jobs ${one ? 'is' : 'are'} part-time.`,
        hi: `हाँ। इन ${n} नौकरियों में से ${p} पार्ट टाइम ${one ? 'है' : 'हैं'}।`,
      },
    );
  }
  add(
    { en: 'How do I apply?', hi: 'आवेदन कैसे करें?' },
    {
      en: 'Open a job and tap Apply. Sign in with your mobile number and the OTP we send you. You do not need a CV, and there is no fee.',
      hi: 'कोई नौकरी खोलें और "आवेदन करें" दबाएँ। अपने मोबाइल नंबर और OTP से साइन इन करें। CV की ज़रूरत नहीं है और कोई फ़ीस नहीं लगती।',
    },
  );
  add(
    { en: 'Is LocalJobs free for job seekers?', hi: 'क्या LocalJobs काम ढूँढने वालों के लिए मुफ़्त है?' },
    {
      en: 'Yes. LocalJobs is free for job seekers. Never pay anyone to get a job, and report any job that asks you for money.',
      hi: 'हाँ। LocalJobs काम ढूँढने वालों के लिए मुफ़्त है। नौकरी के लिए कभी किसी को पैसे न दें, और जो नौकरी पैसे माँगे उसकी शिकायत करें।',
    },
  );
  if (facts.verified > 0) {
    const v = formatNumber(facts.verified);
    add(
      { en: 'Are these employers verified?', hi: 'क्या ये मालिक सत्यापित हैं?' },
      {
        en: `${v} of these jobs ${facts.verified === 1 ? 'is' : 'are'} from employers whose business details we checked; they show a Verified badge.`,
        hi: `इनमें से ${v} नौकरियाँ ऐसे मालिकों की हैं जिनके कारोबार की जानकारी हमने जाँची है; उन पर Verified बैज दिखता है।`,
      },
    );
  }
  return items;
}

/** Link-cluster headings. `C` is the city and `K` the category, in the page's language. */
const CLUSTER_TITLES: Record<string, Record<Lang, (c: string, k: string) => string>> = {
  'by-work': { en: c => `Jobs in ${c} by work`, hi: c => `${c} में काम के हिसाब से नौकरियाँ` },
  more: { en: c => `Part-time and fresher jobs in ${c}`, hi: c => `${c} में पार्ट टाइम और फ्रेशर नौकरियाँ` },
  cities: { en: () => 'Jobs in other cities', hi: () => 'दूसरे शहरों में नौकरियाँ' },
  'same-city': { en: c => `Other jobs in ${c}`, hi: c => `${c} में दूसरी नौकरियाँ` },
  'same-work': { en: (_c, k) => `${k} jobs in other cities`, hi: (_c, k) => `दूसरे शहरों में ${k} की नौकरियाँ` },
  trending: { en: () => 'Popular searches', hi: () => 'लोकप्रिय खोजें' },
  'by-city': { en: (_c, k) => `${k} jobs by city`, hi: (_c, k) => `शहर के हिसाब से ${k} की नौकरियाँ` },
  'other-work': { en: () => 'Other kinds of work', hi: () => 'दूसरे काम' },
  // A job page's "same-city" cluster and the two a not-found page offers.
  'job-same-city': { en: c => `More jobs in ${c}`, hi: c => `${c} में और नौकरियाँ` },
  'any-city': { en: () => 'Jobs by city', hi: () => 'शहर के हिसाब से नौकरियाँ' },
  'any-work': { en: () => 'Jobs by work', hi: () => 'काम के हिसाब से नौकरियाँ' },
};

export function clusterTitle(name: string, lang: Lang, { category, city }: Scope): string {
  return CLUSTER_TITLES[name][lang](city ? cityName(lang, city) : '', category ? LABELS[category][lang] : '');
}

const NOT_FOUND: Record<'listing' | 'job', Record<Lang, { title: string; h1: string; description: string }>> = {
  listing: {
    en: { title: 'Page not found | LocalJobs', h1: 'We could not find this page', description: 'See open jobs by city and by kind of work on LocalJobs.' },
    hi: { title: 'पेज नहीं मिला | LocalJobs', h1: 'यह पेज नहीं मिला', description: 'LocalJobs पर शहर और काम के हिसाब से नौकरियाँ देखें।' },
  },
  job: {
    en: { title: 'Job not found | LocalJobs', h1: 'This job is no longer open', description: 'This job has closed or was removed. See similar jobs on LocalJobs.' },
    hi: { title: 'नौकरी नहीं मिली | LocalJobs', h1: 'यह नौकरी अब खुली नहीं है', description: 'यह नौकरी बंद हो चुकी है या हटा दी गई है। LocalJobs पर मिलती-जुलती नौकरियाँ देखें।' },
  },
};
export const notFound = (kind: 'listing' | 'job', lang: Lang) => NOT_FOUND[kind][lang];

// ---- one job ----

export interface JobFacts {
  title: string;
  location: string | null;
  city: string;
  employment_type: string;
  experience_required: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_type: string | null;
}

const PER: Record<string, Words> = {
  hourly: { en: 'an hour', hi: 'प्रति घंटा' },
  daily: { en: 'a day', hi: 'प्रति दिन' },
  monthly: { en: 'a month', hi: 'महीना' },
};
const EMPLOYMENT: Record<string, Words> = {
  'full-time': { en: 'Full-time', hi: 'फुल टाइम' },
  'part-time': { en: 'Part-time', hi: 'पार्ट टाइम' },
  contract: { en: 'Contract', hi: 'कॉन्ट्रैक्ट' },
  'daily-wage': { en: 'Daily wage', hi: 'दैनिक मजदूरी' },
  temporary: { en: 'Temporary', hi: 'अस्थायी' },
};

/** "₹12,000–18,000 a month" / "₹12,000–18,000 महीना"; null without a number. */
export function pay(job: Pick<JobFacts, 'salary_min' | 'salary_max' | 'salary_type'>, lang: Lang): string | null {
  const { salary_min: low, salary_max: high } = job;
  if (low === null && high === null) return null;
  const amount = low !== null && high !== null && low !== high ? `${rupees(low)}–${formatNumber(high)}` : rupees((low ?? high) as number);
  const per = job.salary_type && PER[job.salary_type];
  return per ? `${amount} ${per[lang]}` : amount;
}

/** "Hinjewadi, Pune", or the city alone when the locality is missing or already names it. */
export function place(location: string | null, city: string): string {
  const local = location?.trim();
  if (!local) return city;
  return local.toLowerCase().includes(city.trim().toLowerCase()) ? local : `${local}, ${city}`;
}

function experience(years: number | null, lang: Lang): string | null {
  if (years === null) return null;
  if (years <= 0) return pick(lang, 'No experience needed', 'अनुभव ज़रूरी नहीं');
  return pick(lang, `${years} ${years === 1 ? 'year' : 'years'} of experience`, `${years} साल का अनुभव`);
}

/** `city` is the city's name in the page's language. */
export function jobTitle(lang: Lang, job: JobFacts, city: string, business: string | null): string {
  if (lang === 'hi') {
    const base = `${city} में ${job.title} की नौकरी`;
    return business ? fit(`${base} – ${business} | LocalJobs`, `${base} | LocalJobs`) : `${base} | LocalJobs`;
  }
  const base = `${job.title} job in`;
  const where = place(job.location, city);
  return business
    ? fit(`${base} ${where} – ${business} | LocalJobs`, `${base} ${city} – ${business} | LocalJobs`, `${base} ${city} | LocalJobs`)
    : fit(`${base} ${where} | LocalJobs`, `${base} ${city} | LocalJobs`);
}

/** Pay, kind of employment, experience and place, from whichever are present. */
export function jobDescription(lang: Lang, job: JobFacts, city: string): string {
  return [
    pay(job, lang),
    EMPLOYMENT[job.employment_type]?.[lang],
    experience(job.experience_required, lang),
    place(job.location, city),
    pick(lang, 'Apply on LocalJobs', 'LocalJobs पर आवेदन करें'),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A job card's second line: "business · locality, city · pay". */
export function cardLine(lang: Lang, job: JobFacts, business: string | null | undefined): string {
  return [business, place(job.location, job.city), pay(job, lang)].filter(Boolean).join(' · ');
}
