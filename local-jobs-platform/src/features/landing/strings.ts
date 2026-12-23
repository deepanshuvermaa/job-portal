import { usePageLanguage } from '../../shared/lib/i18n';
import type { Language } from '../../types';
import { JOB_CATEGORIES } from '../../utils/constants';

/**
 * Copy of the public site's chrome and landing page, English and Hindi side by side. It ships with the landing page
 * instead of the lazily fetched dictionaries, so the first screen never waits on a download. `{slot}` placeholders
 * are filled with `fill`; every claim here must stay true of the product (no invented numbers or reviews).
 */
const en = {
  header: {
    findJobs: 'Find jobs',
    employers: 'For employers',
    login: 'Login',
    myAccount: 'My account',
    /** The switch shows the other language in its own script. */
    switchTo: 'हिंदी',
    switchToHint: 'View this page in Hindi',
    switchFailed: 'Could not change the language. Check your internet and try again.',
  },
  hero: {
    title: 'Find a job in your city',
    subtitle: 'Driver, delivery, helper, cook, security guard, sales and more. Free for job seekers.',
    liveJobs: '{count} jobs open right now',
    what: 'What work?',
    whatPlaceholder: 'e.g. driver, delivery, cook',
    speak: 'Search by speaking',
    where: 'Which city?',
    wherePlaceholder: 'Your city',
    search: 'Search jobs',
    popular: 'Popular searches',
    hiring: 'Hiring? Post your first job free',
  },
  kinds: {
    categoryJobs: '{category} jobs',
    partTimeJobs: 'Part-time jobs',
    fresherJobs: 'Jobs for freshers',
    categoryJobsInCity: '{category} jobs in {city}',
  },
  trust: [
    { title: 'Free for job seekers', text: 'No fee to search, apply or get a call. Ever.' },
    { title: 'Employers call you directly', text: 'No agents and no middlemen between you and the job.' },
    { title: 'No CV needed', text: 'Apply with your mobile number. Your profile works as your CV.' },
  ],
  categories: {
    title: 'Jobs by kind of work',
    subtitle: 'Pick your work to see open jobs across India.',
  },
  cities: {
    title: 'Jobs in your city',
    subtitle: 'Local jobs at shops, restaurants, factories, offices and homes near you.',
    cityJobs: 'Jobs in {city}',
    allCities: 'Search jobs in any city',
  },
  how: {
    title: 'How LocalJobs works',
    seekers: 'Looking for work',
    employers: 'Hiring',
    seekerSteps: [
      { title: 'Search', text: 'Choose your city and the work you do, or search in your own words.' },
      { title: 'Apply with your mobile number', text: 'Sign in with an OTP. No CV, no fee.' },
      { title: 'Get a call', text: 'The employer sees your application and calls you for an interview.' },
    ],
    employerSteps: [
      { title: 'Sign up with your mobile', text: 'Add your business name and city.' },
      { title: 'Post a job in two minutes', text: 'It goes live at once. Your first active job is free.' },
      { title: 'Call the right people', text: 'See who applied and invite the ones you like for an interview.' },
    ],
  },
  why: {
    title: 'Why people use LocalJobs',
    items: [
      { title: 'Jobs close to home', text: 'Search by city, or share your location to see the nearest jobs first.' },
      { title: 'Your number stays private', text: 'It is never shown on the site. An employer sees it only to contact you, and you get a message when they do.' },
      { title: 'Verified employers', text: 'A Verified badge means our team has checked the business details.' },
      { title: 'In Hindi or English', text: 'Use the whole app in the language you are comfortable with, and switch any time.' },
    ],
  },
  safety: {
    title: 'Stay safe while looking for work',
    tips: [
      'Never pay for a job. A real employer does not ask for money to give you work.',
      'Meet for interviews at the workplace, in the daytime.',
      'Never tell anyone your OTP, bank details or Aadhaar number on a call.',
      'Report any job that asks for money. Our team checks every report.',
    ],
  },
  employers: {
    title: 'Hiring in your city?',
    text: 'Post a job and get applications from people nearby: drivers, helpers, cooks, delivery staff, guards and more.',
    points: ['Your first active job is free', '2 free interview credits every month', 'Live as soon as you post'],
    post: 'Post a job',
    pricing: 'See plans and prices',
  },
  testimonials: {
    title: 'What people say',
  },
  faq: {
    title: 'Questions people ask',
    items: [
      {
        q: 'Is LocalJobs free for job seekers?',
        a: 'Yes. Searching, applying and getting calls from employers is free. Never pay anyone who asks for money to give you a job.',
      },
      {
        q: 'Do I need a CV?',
        a: 'No. Sign in with your mobile number and fill in a short profile: your work, experience and city. Your profile works as your CV.',
      },
      {
        q: 'How do I apply for a job?',
        a: 'Open a job, tap Apply, and sign in with your mobile number and the OTP we send. The employer then sees your application.',
      },
      {
        q: 'Which cities have jobs?',
        a: 'Employers post jobs from cities and towns all over India. Search your city to see what is open, or share your location to see the nearest jobs.',
      },
      {
        q: 'How do employers post a job?',
        a: 'Sign up with your mobile number, add your business details and post the job. It goes live at once and our team reviews new posts. Your first active job is free.',
      },
      {
        q: 'What does the Verified badge mean?',
        a: "Our team has checked that employer's business details. Even so, never pay for a job, and report anything that feels wrong.",
      },
      {
        q: 'Can I use LocalJobs in Hindi?',
        a: 'Yes. Switch between Hindi and English at the top of the page.',
      },
    ],
  },
  cta: {
    title: 'Your next job could be close by',
    text: 'It takes a minute to start with your mobile number.',
    findJobs: 'Find jobs',
    postJob: 'Post a job',
  },
  footer: {
    artTitle: 'Jobs in cities across India',
    byCity: 'Jobs by city',
    byWork: 'Jobs by work',
    popular: 'Popular searches',
    seekers: 'For job seekers',
    employers: 'For employers',
    findJobs: 'Find jobs',
    createProfile: 'Create your profile',
    jobAlerts: 'Job alerts',
    postJob: 'Post a job',
    findWorkers: 'Find workers',
    pricing: 'Plans and prices',
    contact: 'Contact us',
    terms: 'Terms of use',
    privacy: 'Privacy policy',
    refund: 'Refund policy',
    grievance: 'Grievances',
    tagline: 'Connecting local workers with local jobs',
    copyright: '© {year} LocalJobs. All rights reserved.',
    cityBanner: 'Jobs in {city}',
  },
};

export type LandingStrings = typeof en;

const hi: LandingStrings = {
  header: {
    findJobs: 'नौकरी खोजें',
    employers: 'नियोक्ताओं के लिए',
    login: 'लॉगिन',
    myAccount: 'मेरा खाता',
    switchTo: 'English',
    switchToHint: 'यह पेज अंग्रेज़ी में देखें',
    switchFailed: 'भाषा नहीं बदल पाई। इंटरनेट देखकर फिर कोशिश करें।',
  },
  hero: {
    title: 'अपने शहर में नौकरी पाएँ',
    subtitle: 'ड्राइवर, डिलीवरी, हेल्पर, रसोइया, सिक्योरिटी गार्ड, सेल्स और भी बहुत काम। काम ढूँढने वालों के लिए मुफ़्त।',
    liveJobs: 'अभी {count} नौकरियाँ खुली हैं',
    what: 'कौन-सा काम?',
    whatPlaceholder: 'जैसे ड्राइवर, डिलीवरी, रसोइया',
    speak: 'बोलकर खोजें',
    where: 'कौन-सा शहर?',
    wherePlaceholder: 'आपका शहर',
    search: 'नौकरी खोजें',
    popular: 'लोग ये खोज रहे हैं',
    hiring: 'कर्मचारी चाहिए? पहली नौकरी मुफ़्त पोस्ट करें',
  },
  kinds: {
    categoryJobs: '{category} की नौकरी',
    partTimeJobs: 'पार्ट टाइम नौकरी',
    fresherJobs: 'फ्रेशर के लिए नौकरी',
    categoryJobsInCity: '{city} में {category} की नौकरी',
  },
  trust: [
    { title: 'काम ढूँढने वालों के लिए मुफ़्त', text: 'खोजने, आवेदन करने या कॉल पाने का कोई पैसा नहीं। कभी नहीं।' },
    { title: 'मालिक सीधे आपको कॉल करते हैं', text: 'आपके और नौकरी के बीच कोई एजेंट या बिचौलिया नहीं।' },
    { title: 'CV की ज़रूरत नहीं', text: 'मोबाइल नंबर से आवेदन करें। आपकी प्रोफ़ाइल ही आपका CV है।' },
  ],
  categories: {
    title: 'काम के हिसाब से नौकरियाँ',
    subtitle: 'अपना काम चुनें और पूरे भारत की खुली नौकरियाँ देखें।',
  },
  cities: {
    title: 'आपके शहर में नौकरियाँ',
    subtitle: 'आपके पास की दुकानों, रेस्टोरेंट, फैक्ट्रियों, दफ़्तरों और घरों में लोकल नौकरियाँ।',
    cityJobs: '{city} में नौकरियाँ',
    allCities: 'किसी भी शहर में नौकरी खोजें',
  },
  how: {
    title: 'LocalJobs कैसे काम करता है',
    seekers: 'काम ढूँढ रहे हैं',
    employers: 'कर्मचारी चाहिए',
    seekerSteps: [
      { title: 'खोजें', text: 'अपना शहर और अपना काम चुनें, या अपने शब्दों में खोजें।' },
      { title: 'मोबाइल नंबर से आवेदन करें', text: 'OTP से लॉगिन करें। न CV, न कोई फ़ीस।' },
      { title: 'कॉल पाएँ', text: 'मालिक आपका आवेदन देखकर इंटरव्यू के लिए कॉल करता है।' },
    ],
    employerSteps: [
      { title: 'मोबाइल से साइन अप करें', text: 'अपने बिज़नेस का नाम और शहर डालें।' },
      { title: 'दो मिनट में नौकरी पोस्ट करें', text: 'नौकरी तुरंत लाइव हो जाती है। पहली चालू नौकरी मुफ़्त है।' },
      { title: 'सही लोगों को बुलाएँ', text: 'देखें किसने आवेदन किया और पसंद के लोगों को इंटरव्यू के लिए बुलाएँ।' },
    ],
  },
  why: {
    title: 'लोग LocalJobs क्यों चुनते हैं',
    items: [
      { title: 'घर के पास नौकरी', text: 'शहर से खोजें, या अपनी लोकेशन दें और सबसे पास की नौकरियाँ पहले देखें।' },
      { title: 'आपका नंबर सुरक्षित', text: 'आपका नंबर साइट पर कभी नहीं दिखता। मालिक इसे सिर्फ़ आपसे संपर्क करने के लिए देख पाता है, और तब आपको मैसेज आता है।' },
      { title: 'सत्यापित नियोक्ता', text: 'Verified बैज का मतलब है कि हमारी टीम ने बिज़नेस की जानकारी जाँची है।' },
      { title: 'हिंदी या अंग्रेज़ी में', text: 'पूरा ऐप अपनी पसंद की भाषा में चलाएँ, और जब चाहें बदलें।' },
    ],
  },
  safety: {
    title: 'काम ढूँढते समय सावधान रहें',
    tips: [
      'नौकरी के लिए कभी पैसे न दें। असली मालिक काम देने के पैसे नहीं माँगता।',
      'इंटरव्यू के लिए काम की जगह पर, दिन में मिलें।',
      'फ़ोन पर किसी को अपना OTP, बैंक की जानकारी या आधार नंबर न बताएँ।',
      'जो नौकरी पैसे माँगे, उसकी रिपोर्ट करें। हमारी टीम हर रिपोर्ट देखती है।',
    ],
  },
  employers: {
    title: 'अपने शहर में कर्मचारी चाहिए?',
    text: 'नौकरी पोस्ट करें और पास के लोगों से आवेदन पाएँ: ड्राइवर, हेल्पर, रसोइया, डिलीवरी, गार्ड और भी।',
    points: ['पहली चालू नौकरी मुफ़्त', 'हर महीने 2 इंटरव्यू क्रेडिट मुफ़्त', 'पोस्ट करते ही नौकरी लाइव'],
    post: 'नौकरी पोस्ट करें',
    pricing: 'प्लान और कीमतें देखें',
  },
  testimonials: {
    title: 'लोग क्या कहते हैं',
  },
  faq: {
    title: 'लोग ये पूछते हैं',
    items: [
      {
        q: 'क्या LocalJobs काम ढूँढने वालों के लिए मुफ़्त है?',
        a: 'हाँ। नौकरी खोजना, आवेदन करना और मालिक से कॉल पाना मुफ़्त है। नौकरी देने के नाम पर पैसे माँगने वाले को कभी पैसे न दें।',
      },
      {
        q: 'क्या CV ज़रूरी है?',
        a: 'नहीं। मोबाइल नंबर से लॉगिन करें और छोटी-सी प्रोफ़ाइल भरें: आपका काम, अनुभव और शहर। आपकी प्रोफ़ाइल ही आपका CV है।',
      },
      {
        q: 'नौकरी के लिए आवेदन कैसे करें?',
        a: 'नौकरी खोलें, आवेदन करें दबाएँ, और अपने मोबाइल नंबर और हमारे भेजे OTP से लॉगिन करें। फिर मालिक आपका आवेदन देखता है।',
      },
      {
        q: 'किन शहरों में नौकरियाँ हैं?',
        a: 'पूरे भारत के शहरों और कस्बों से नियोक्ता नौकरियाँ डालते हैं। अपना शहर खोजें, या अपनी लोकेशन दें और सबसे पास की नौकरियाँ देखें।',
      },
      {
        q: 'नियोक्ता नौकरी कैसे पोस्ट करें?',
        a: 'मोबाइल नंबर से साइन अप करें, बिज़नेस की जानकारी डालें और नौकरी पोस्ट करें। नौकरी तुरंत लाइव होती है और हमारी टीम नई पोस्ट जाँचती है। पहली चालू नौकरी मुफ़्त है।',
      },
      {
        q: 'Verified बैज का क्या मतलब है?',
        a: 'हमारी टीम ने उस नियोक्ता के बिज़नेस की जानकारी जाँची है। फिर भी नौकरी के लिए कभी पैसे न दें, और कुछ गलत लगे तो रिपोर्ट करें।',
      },
      {
        q: 'क्या LocalJobs हिंदी में चलता है?',
        a: 'हाँ। पेज के ऊपर से हिंदी और अंग्रेज़ी के बीच बदलें।',
      },
    ],
  },
  cta: {
    title: 'अगली नौकरी शायद आपके पास ही हो',
    text: 'मोबाइल नंबर से शुरू करने में एक मिनट लगता है।',
    findJobs: 'नौकरी खोजें',
    postJob: 'नौकरी पोस्ट करें',
  },
  footer: {
    artTitle: 'पूरे भारत के शहरों में नौकरियाँ',
    byCity: 'शहर के हिसाब से नौकरियाँ',
    byWork: 'काम के हिसाब से नौकरियाँ',
    popular: 'लोकप्रिय खोजें',
    seekers: 'काम ढूँढने वालों के लिए',
    employers: 'नियोक्ताओं के लिए',
    findJobs: 'नौकरी खोजें',
    createProfile: 'अपनी प्रोफ़ाइल बनाएँ',
    jobAlerts: 'नौकरी अलर्ट',
    postJob: 'नौकरी पोस्ट करें',
    findWorkers: 'कर्मचारी खोजें',
    pricing: 'प्लान और कीमतें',
    contact: 'संपर्क करें',
    terms: 'इस्तेमाल की शर्तें',
    privacy: 'गोपनीयता नीति',
    refund: 'रिफ़ंड नीति',
    grievance: 'शिकायत',
    tagline: 'लोकल कामगारों को लोकल नौकरियों से जोड़ना',
    copyright: '© {year} LocalJobs. सर्वाधिकार सुरक्षित।',
    cityBanner: '{city} में नौकरियाँ',
  },
};

const LANDING_STRINGS: Record<Language, LandingStrings> = { en, hi };

export function getLandingStrings(lang: Language): LandingStrings {
  return LANDING_STRINGS[lang] ?? LANDING_STRINGS.hi;
}

/** The copy in the page's language (see `PageLanguage`). */
export function useLandingStrings() {
  const lang = usePageLanguage();
  return { s: getLandingStrings(lang), lang };
}

/** Fills `{slot}` placeholders; unknown slots stay as written. */
export const fill = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));

/** "Driver jobs" / "ड्राइवर की नौकरी" for a work key, including the `part-time` and `fresher` pages. */
export function kindJobs(s: LandingStrings, lang: Language, kind: string): string {
  if (kind === 'part-time') return s.kinds.partTimeJobs;
  if (kind === 'fresher') return s.kinds.fresherJobs;
  return fill(s.kinds.categoryJobs, { category: kindName(lang, kind) });
}

/** The work's own name ("Driver" / "ड्राइवर"); the key itself if it is not a known kind of work. */
export function kindName(lang: Language, kind: string): string {
  const category = JOB_CATEGORIES.find((c) => c.value === kind);
  if (!category) return kind;
  return lang === 'hi' ? category.labelHi : category.label;
}
