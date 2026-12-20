/**
 * Judges a job's content: whether it can go live or must wait for an admin. Pure, so the rules are
 * testable without a database. How many jobs an employer may keep open is not judged here; that is
 * the plan limit, enforced when a job is inserted or reopened (PLAN_LIMIT).
 */

export interface JobForModeration {
  title: string;
  description: string;
}

export type ModerationReason = { code: 'RISKY_PHRASE'; phrase: string };

export interface ModerationResult {
  decision: 'publish' | 'hold';
  reasons: ModerationReason[];
}

/**
 * Phrases scammers use to take money from job seekers. Held jobs are read by a person, so the list
 * leans towards catching too much. Hindi is in Devanagari; common Hinglish spellings are included
 * because that is how many ads are typed.
 */
const RISKY_PHRASES = [
  'registration fee', 'registration fees', 'registration charge', 'registration charges', 'registration money',
  'security deposit', 'security amount', 'security money', 'deposit', 'joining fee', 'joining fees', 'joining charge',
  'processing fee', 'processing charge', 'application fee', 'form fee', 'training fee', 'kit fee', 'pay to apply',
  'pay for job', 'pay first', 'advance payment', 'refundable amount',
  'paise jama', 'paisa jama', 'paise jamaa', 'rs jama',
  'रजिस्ट्रेशन फीस', 'रजिस्ट्रेशन शुल्क', 'रजिस्ट्रेशन चार्ज', 'पंजीकरण शुल्क', 'पंजीकरण फीस',
  'सिक्योरिटी डिपॉजिट', 'सिक्योरिटी अमाउंट', 'सिक्योरिटी मनी', 'सिक्योरिटी राशि', 'डिपॉजिट', 'जमानत राशि',
  'पैसे जमा', 'पैसा जमा', 'रुपये जमा', 'जमा राशि', 'जॉइनिंग फीस', 'जॉइनिंग चार्ज', 'प्रोसेसिंग फीस', 'फॉर्म फीस',
  'ट्रेनिंग फीस', 'अग्रिम राशि', 'एडवांस पेमेंट',
  // Asking for money in plain words, in English, Hindi and Hinglish.
  'send money', 'money first', 'pay rs', 'pay money', 'pay to get', 'pay for the job', 'upi first', 'advance money', 'advance fee',
  'advance amount', 'fee', 'fees', 'charges first',
  'paise bhejo', 'paise bhejein', 'paisa bhejo', 'pehle paise', 'pehle paisa', 'jama rashi', 'advance paise',
  'फीस', 'शुल्क', 'पैसे भेजो', 'पैसे भेजें', 'पैसे भेजिए', 'पैसा भेजो', 'पहले पैसे', 'पहले पैसा', 'एडवांस', 'अडवांस',
];

/**
 * "No deposit", "bina security deposit": a promise not to charge is the opposite of a warning. English
 * and Hindi negate before the phrase; Hindi and Hinglish also negate after it ("deposit nahi").
 */
const NEGATE_BEFORE = ['no', 'not', 'without', 'zero', 'nil', 'nahi', 'nahin', 'bina', 'नहीं', 'नही', 'बिना'];
const NEGATE_AFTER = ['nahi', 'nahin', 'नहीं', 'नही'];
const NEGATION_WINDOW = 2;

const WORD = '[\\p{L}\\p{M}\\p{N}]';

/** Same folding for ad text and phrase list: Unicode compatibility form, lower case, punctuation as spaces. */
function fold(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/₹/g, ' rs ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const beforeSet = new Set(NEGATE_BEFORE.map(fold));
const afterSet = new Set(NEGATE_AFTER.map(fold));

function isNegated(folded: string, start: number, end: number): boolean {
  const before = folded.slice(0, start).split(' ').filter(Boolean).slice(-NEGATION_WINDOW);
  const after = folded.slice(end).split(' ').filter(Boolean).slice(0, NEGATION_WINDOW);
  return before.some(w => beforeSet.has(w)) || after.some(w => afterSet.has(w));
}

const MATCHERS = [...new Set(RISKY_PHRASES.map(fold))].map(phrase => ({
  phrase,
  // Whole words only, so "deposit" does not fire inside "depository". Spaces inside a phrase are optional,
  // because ads are typed as "payfirst" and "registrationfee" as often as with a space.
  pattern: new RegExp(`(?<!${WORD})${phrase.split(' ').map(escape).join(' ?')}(?!${WORD})`, 'gu'),
}));

/**
 * Money demands are worded too many ways for a phrase list ("UPI pe 300 bhejo tabhi job milegi"), so
 * these rules look for a payment channel, an amount or a fee word near a send/pay verb. They run on
 * folded text: one space between words, "₹" already turned into "rs". Words that mean pay is being
 * offered (salary, per month, milega) end a gap, so "Rs 500 per day, khana dena hoga" is not a demand.
 */
const MONEY_WORD = '(?:paise|paisa|rs|rupaye|rupees|rupay|rupiya|inr|payment|fees?|amount|money|पैसे|पैसा|रुपये|रुपए|रूपये|रुपया|पेमेंट|फीस)';
const CHANNEL = '(?:upi|paytm|phone ?pe|g ?pay|google ?pay|bhim|bank|account|यूपीआई|पेटीएम|फोन ?पे|गूगल ?पे|जीपे|बैंक|अकाउंट|खाते)';
const SEND_VERB =
  '(?:bhej ?(?:o|iye|ein|do|dijiye|dena|na)|send|भेजो|भेजें|भेजिए|भेज ?दो)';
const PAY_VERB =
  '(?:(?:transfer|pay|जमा|ट्रांसफर) ?(?:karo|kar ?do|kijiye|karna|karein|कीजिए|करो|करें|करना|कर ?दो)|jama ?(?:karo|kar ?do|kijiye|karna|karein|karwa)|de ?do|दे ?दो|dena ?(?:hoga|padega)|dene ?honge|देना ?(?:होगा|पड़ेगा)|देने ?होंगे)';
const GIVE_VERB = '(?:dene|dena|deni|dein|bharna|bharne|lagenge|lagega|lagegi|देने|देना|देनी|दें|भरना|भरने|लगेंगे|लगेगा|लगेगी)';
const CURRENCY = '(?:rs|rupaye|rupees|rupay|rupiya|inr|रुपये|रुपए|रूपये|रुपया|रु)';
const AMOUNT = `(?:${CURRENCY} ?\\d+(?: \\d{3})*|\\d+(?: \\d{3})* ?${CURRENCY})`;
const SMALL_NUMBER = '\\d{3,6}';
const OFFERED_PAY =
  '(?:salary|pay|wage|wages|per|month|monthly|daily|din|mahina|mahine|tankhwah|bonus|incentive|milega|milegi|milenge|वेतन|सैलरी|तनख्वाह|महीना|महीने|रोज|दिन|मिलेगा|मिलेगी|मिलेंगे|बोनस)';
const gap = (max: number) => `(?: (?!${OFFERED_PAY}(?!${WORD}))${WORD}+){0,${max}}`;
const FEE_KIND = '(?:charges?|fees?|money|amount|deposit|payment|rashi|shulk|paise|paisa|चार्ज|चार्जेस|फीस|शुल्क|राशि|पैसे|पैसा|रुपये|डिपॉजिट|अमाउंट)';
const FEE_FOR =
  '(?:registration|joining|security|processing|training|admission|verification|medical|uniform|id card|form|document|booking|login|activation|kit|रजिस्ट्रेशन|जॉइनिंग|ज्वाइनिंग|सिक्योरिटी|प्रोसेसिंग|ट्रेनिंग|फॉर्म|वेरिफिकेशन|मेडिकल|यूनिफॉर्म|आईडी कार्ड)';
const JOB_WORD = '(?:job|naukri|nokri|kaam|joining|interview|selection|training|registration|verification|seat|form|नौकरी|जॉब|काम|जॉइनिंग|ज्वाइनिंग|सिलेक्शन|ट्रेनिंग|रजिस्ट्रेशन)';

/** `need`: the match must also hold a money word or number, for verbs like "send" that are harmless alone. */
const MONEY_NEEDED = new RegExp(`(?<!${WORD})(?:${SMALL_NUMBER}|${MONEY_WORD}|charges?|राशि)(?!${WORD})`, 'u');
const PATTERN_RULES: { source: string; need?: RegExp }[] = [
  // A payment channel next to a pay verb, or next to a send verb with money in between.
  { source: `${CHANNEL}${gap(5)} ${PAY_VERB}` },
  { source: `${PAY_VERB}${gap(5)} ${CHANNEL}` },
  { source: `${CHANNEL}${gap(5)} ${SEND_VERB}`, need: MONEY_NEEDED },
  { source: `${SEND_VERB}${gap(5)} ${CHANNEL}`, need: MONEY_NEEDED },
  // An amount next to a send, pay or "will have to give" verb.
  { source: `${AMOUNT}${gap(3)} (?:${GIVE_VERB}|${PAY_VERB}|${SEND_VERB})` },
  { source: `(?:${SEND_VERB}|${PAY_VERB}) ${AMOUNT}` },
  { source: `${SMALL_NUMBER} (?:${SEND_VERB}|${PAY_VERB})` },
  // Money first, then the job.
  { source: `${MONEY_WORD}${gap(8)} (?:tabhi|tab hi|तभी) ${JOB_WORD} (?:milegi|milega|pakki|confirm|hogi|hoga|मिलेगी|मिलेगा|पक्की|होगी|होगा)` },
  { source: `(?:pehle|पहले) (?:payment|fees?|rs|rupaye|rupees|amount|jama|deposit|पेमेंट|फीस|रुपये|जमा|अमाउंट)` },
  { source: `${JOB_WORD} (?:ke liye|ke lie|k liye|के लिए) (?:paise|paisa|fees?|payment|charges?|पैसे|पैसा|फीस|पेमेंट|शुल्क|चार्ज)(?! (?:mil|मिल))` },
  // Named charges and advances.
  { source: `${FEE_FOR} ${FEE_KIND}` },
  { source: `${FEE_FOR} (?:ke liye|के लिए) (?:paise|paisa|rs|rupaye|पैसे|रुपये|${SMALL_NUMBER})` },
  { source: `(?:advance|एडवांस) (?:charges?|deposit|fees?|payment|rashi|paise|paisa|चार्ज|डिपॉजिट|फीस|पैसे)` },
  { source: `(?:advance|एडवांस) (?:${CURRENCY}|\\d+)${gap(2)} (?:dena|dene|jama|dein|do|lagega|lagenge|bhejo|padega|deni|देना|देने|जमा|दें|लगेगा)` },
  { source: `(?:advance|एडवांस) (?:dena|dene|jama|dein|do|bhejo|देना|देने|जमा|दें)` },
];

const PATTERN_MATCHERS = PATTERN_RULES.map(({ source, need }) => ({
  pattern: new RegExp(`(?<!${WORD})${source}(?!${WORD})`.normalize('NFKC'), 'gu'),
  need,
}));

/**
 * Risky phrases found in `text`, each reported once, skipping ones the ad explicitly rules out. A phrase
 * that only repeats part of a longer match ("fee" inside "registration fee") is dropped, so the admin
 * reads one reason per scam wording.
 */
export function findRiskyPhrases(text: string): string[] {
  const folded = fold(text);
  const hits: { phrase: string; start: number; end: number; rule?: true }[] = [];
  for (const { phrase, pattern } of MATCHERS) {
    for (const match of folded.matchAll(pattern)) {
      const end = match.index + match[0].length;
      if (!isNegated(folded, match.index, end)) hits.push({ phrase, start: match.index, end });
    }
  }
  for (const { pattern, need } of PATTERN_MATCHERS) {
    for (const match of folded.matchAll(pattern)) {
      const end = match.index + match[0].length;
      if ((!need || need.test(match[0])) && !isNegated(folded, match.index, end)) hits.push({ phrase: match[0], start: match.index, end, rule: true });
    }
  }
  // A listed phrase is what the admin reads best, so a rule match that only wraps one gives way to it.
  const wrapsListed = (h: (typeof hits)[number]) => h.rule && hits.some(o => !o.rule && o.start >= h.start && o.end <= h.end);
  const inside = (a: (typeof hits)[number], b: (typeof hits)[number]) =>
    a !== b && !(b.rule && !a.rule) && a.start >= b.start && a.end <= b.end && (a.end - a.start < b.end - b.start);
  return [...new Set(hits.filter(h => !wrapsListed(h) && !hits.some(other => inside(h, other))).map(h => h.phrase))];
}

export function assessJob(job: JobForModeration): ModerationResult {
  const reasons: ModerationReason[] = findRiskyPhrases(`${job.title}\n${job.description}`).map(phrase => ({ code: 'RISKY_PHRASE', phrase }));
  return { decision: reasons.length > 0 ? 'hold' : 'publish', reasons };
}
