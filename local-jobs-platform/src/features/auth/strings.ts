import React from 'react';
import { useAppStore } from '../../store/appStore';
import type { Language } from '../../types';

/**
 * Every user-visible string of the auth feature, English and Hindi written together.
 * Sentences that embed a link or a number use `{slot}` templates (see `fillTemplate`)
 * so word order can differ between languages; fragments are never concatenated.
 * Leaves are plain strings so the module fits the app's i18n registry (`authStrings`).
 */
const en = {
  brand: 'LocalJobs',
  languageToggleLabel: 'Language',
  accountRestored: 'Welcome back. Your account will not be deleted.',

  brandHeadline: 'Work and workers, right in your city',
  brandTagline: 'अपने शहर में काम पाएं',
  brandLiveJobs: '{count} jobs are open right now',
  brandPointPrivacy: 'Your number stays hidden until you choose to share it',
  brandPointFree: 'Free for people looking for work',
  brandPointDirect: 'Employers call you directly, no agents',

  phoneTitle: 'Login or create account',
  phoneSubtitle: "We'll send a 6-digit code by SMS",
  intentLegend: 'New here? Tell us what you need (optional)',
  intentWorker: 'I want a job',
  intentEmployer: 'I want to hire',
  phoneLabel: 'Mobile number',
  phonePlaceholder: '10-digit number',
  getOtp: 'Get OTP',
  sending: 'Sending…',
  trustLine: 'Your number is never shown to anyone without your permission',
  consent: 'By continuing you agree to the {terms} and {privacy}.',
  terms: 'Terms',
  privacy: 'Privacy Policy',
  whatsappOptIn: 'Send me job updates on WhatsApp',
  notYou: 'Not you? Use another number',

  usePassword: 'Sign in with a password instead',
  useOtp: 'Sign in with an OTP instead',
  passwordTitle: 'Sign in with password',
  passwordSubtitle: 'For accounts that have a password. New here? Sign in with an OTP.',
  passwordLabel: 'Password',
  showPassword: 'Show password',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  forgotPassword: 'Forgot your password? Sign in with an OTP. You can set a new password after that.',
  chooseTitle: 'Choose your own password',
  chooseSubtitle: 'Our team set the password you just used. Choose one that only you know. You will sign in with it from now on.',
  newPasswordLabel: 'New password',
  passwordRules: 'At least 8 characters. Do not use your mobile number.',
  saveAndContinue: 'Save and continue',
  saving: 'Saving…',

  otpTitle: 'Enter OTP',
  otpSentTo: 'Sent by SMS to {phone}',
  edit: 'Edit',
  editNumberLabel: 'Edit mobile number',
  otpLabel: '6-digit OTP',
  verify: 'Continue',
  verifying: 'Checking…',
  resendIn: 'Resend code in {time}',
  resend: 'Resend code',
  trouble: 'Having trouble? Try again later or contact support.',

  roleTitle: 'What are you looking for?',
  roleSubtitle: 'Choose one to set up your account',
  roleWorkerTitle: 'I want a job',
  roleWorkerBody: 'Find work near you',
  roleEmployerTitle: 'I want to hire',
  roleEmployerBody: 'Find staff for your shop or business',
  signingUpAs: 'Signing up with {phone}',

  workerTitle: 'Just a few details',
  workerSubtitle: 'You can add the rest to your profile later',
  nameLabel: 'Your name',
  namePlaceholder: 'e.g. Ramesh Kumar',
  cityLabel: 'Your city',
  cityPlaceholder: 'Type your city',
  skillsLegend: 'What work do you do? (optional)',
  skillsLimit: 'Choose up to {count}',
  skillsLimitHit: 'You can choose only {count}. Tap one you picked to remove it first.',
  workerSubmit: 'Start finding jobs',
  switchToEmployer: 'Want to hire instead?',

  employerTitle: 'Tell us about your business',
  employerSubtitle: 'You can add documents and other details later',
  businessNameLabel: 'Shop or company name',
  businessNamePlaceholder: 'e.g. Sharma General Store',
  businessCityLabel: 'City',
  businessTypeLegend: 'What kind of business? (optional)',
  employerSubmit: 'Start hiring',
  switchToWorker: 'Looking for a job instead?',
  creating: 'Creating your account…',

  nameRequired: 'Enter your name (at least 2 letters)',
  businessNameRequired: 'Enter your shop or company name (at least 2 letters)',
  cityRequired: 'Enter your city',
  charsLeft: '{count} characters left',
  signedInAsWorker: 'This number is a job-seeker account, so we signed you in as a worker. To hire, sign up with a different number.',
  signedInAsEmployer: 'This number is an employer account, so we signed you in as an employer. To find a job, sign up with a different number.',

  adminTitle: 'Admin login',
  adminSubtitle: 'Use the mobile number registered as an admin',

  verifyPendingTitle: 'ID check in progress',
  verifyPendingBody:
    'You can use LocalJobs right now. When our team has checked your details, a verified badge appears on your profile.',
  verifyApprovedTitle: 'You are verified',
  verifyApprovedBody: 'Your profile shows the verified badge.',
  verifyRejectedTitle: 'Your details need a fix',
  verifyRejectedBody: 'Your account still works. Update your details and we will check them again.',
  verifyReasonLabel: 'Reason',
  goToDashboard: 'Go to dashboard',
  updateProfile: 'Update profile',

  loading: 'Loading',
  contactUs: 'Contact us for help',

  errors: {
    invalidPhone: 'Enter a valid 10-digit mobile number',
    phoneNotSupported: 'Only Indian mobile numbers (+91) can sign in. Use a mobile number that starts with 6, 7, 8 or 9.',
    wrongCode: 'Wrong code. Check the SMS and try again',
    codeIncomplete: 'Enter the 6-digit code',
    codeExpired: 'Code expired. Tap Resend',
    tooMany: 'Too many attempts. Please try after some time',
    offline: 'No internet. Check your connection',
    suspended: 'Your account is on hold. You cannot use LocalJobs right now.',
    removed: 'This account was removed. If you think this is a mistake, contact us.',
    validation: 'Some details are not right. Check them and try again',
    notAdmin: 'This number is not an admin account',
    sessionLost: 'Your login has timed out. Enter your number again',
    generic: 'Something went wrong. Please try again',
    passwordMissing: 'Enter your password',
    wrongPassword: 'Wrong mobile number or password',
    passwordLocked: 'Too many wrong passwords. Try again in 15 minutes, or sign in with an OTP.',
    passwordExpired: 'This password no longer works. Sign in with an OTP instead.',
    passwordShort: 'Use at least 8 characters',
    passwordHasPhone: 'Do not use your mobile number in your password',
    passwordSame: 'Choose a different password from the one our team gave you',
  },
};

export type AuthStrings = typeof en;

const hi: AuthStrings = {
  brand: 'LocalJobs',
  languageToggleLabel: 'भाषा',
  accountRestored: 'वापस आने पर स्वागत है। आपका अकाउंट डिलीट नहीं होगा।',

  brandHeadline: 'अपने शहर में काम भी, कामगार भी',
  brandTagline: 'अपने शहर में काम पाएं',
  brandLiveJobs: 'अभी {count} नौकरियाँ खुली हैं',
  brandPointPrivacy: 'आपकी मर्ज़ी के बिना आपका नंबर किसी को नहीं दिखता',
  brandPointFree: 'काम ढूँढने वालों के लिए बिल्कुल मुफ़्त',
  brandPointDirect: 'मालिक सीधे आपको कॉल करते हैं, कोई एजेंट नहीं',

  phoneTitle: 'लॉगिन करें या नया अकाउंट बनाएं',
  phoneSubtitle: 'हम SMS से 6 अंकों का कोड भेजेंगे',
  intentLegend: 'नए हैं? बताइए आपको क्या चाहिए (ज़रूरी नहीं)',
  intentWorker: 'मुझे काम चाहिए',
  intentEmployer: 'मुझे स्टाफ चाहिए',
  phoneLabel: 'मोबाइल नंबर',
  phonePlaceholder: '10 अंकों का नंबर',
  getOtp: 'OTP पाएं',
  sending: 'भेज रहे हैं…',
  trustLine: 'आपका नंबर आपकी अनुमति के बिना किसी को नहीं दिखेगा',
  consent: 'आगे बढ़कर आप {terms} और {privacy} मान रहे हैं।',
  terms: 'नियम',
  privacy: 'प्राइवेसी पॉलिसी',
  whatsappOptIn: 'मुझे WhatsApp पर नौकरी की खबरें भेजें',
  notYou: 'आप नहीं हैं? दूसरा नंबर डालें',

  usePassword: 'पासवर्ड से लॉगिन करें',
  useOtp: 'OTP से लॉगिन करें',
  passwordTitle: 'पासवर्ड से लॉगिन',
  passwordSubtitle: 'उन अकाउंट के लिए जिनका पासवर्ड है। नए हैं? OTP से लॉगिन करें।',
  passwordLabel: 'पासवर्ड',
  showPassword: 'पासवर्ड दिखाएँ',
  signIn: 'लॉगिन करें',
  signingIn: 'लॉगिन हो रहा है…',
  forgotPassword: 'पासवर्ड भूल गए? OTP से लॉगिन करें। उसके बाद नया पासवर्ड बना सकते हैं।',
  chooseTitle: 'अपना पासवर्ड चुनें',
  chooseSubtitle: 'अभी वाला पासवर्ड हमारी टीम ने बनाया था। ऐसा पासवर्ड चुनें जो सिर्फ़ आपको पता हो। आगे से इसी से लॉगिन करेंगे।',
  newPasswordLabel: 'नया पासवर्ड',
  passwordRules: 'कम से कम 8 अक्षर। अपना मोबाइल नंबर न रखें।',
  saveAndContinue: 'सेव करें और आगे बढ़ें',
  saving: 'सेव हो रहा है…',

  otpTitle: 'OTP डालें',
  otpSentTo: '{phone} पर SMS से भेजा गया',
  edit: 'बदलें',
  editNumberLabel: 'मोबाइल नंबर बदलें',
  otpLabel: '6 अंकों का OTP',
  verify: 'आगे बढ़ें',
  verifying: 'जाँच रहे हैं…',
  resendIn: '{time} में OTP दोबारा मंगा सकते हैं',
  resend: 'दोबारा भेजें',
  trouble: 'दिक्कत आ रही है? थोड़ी देर बाद कोशिश करें या हमसे संपर्क करें।',

  roleTitle: 'आप क्या ढूँढ रहे हैं?',
  roleSubtitle: 'अकाउंट बनाने के लिए एक चुनें',
  roleWorkerTitle: 'मुझे काम चाहिए',
  roleWorkerBody: 'अपने आस-पास काम ढूँढें',
  roleEmployerTitle: 'मुझे स्टाफ चाहिए',
  roleEmployerBody: 'अपनी दुकान या कंपनी के लिए स्टाफ ढूँढें',
  signingUpAs: '{phone} से अकाउंट बन रहा है',

  workerTitle: 'बस थोड़ी सी जानकारी',
  workerSubtitle: 'बाकी बातें बाद में प्रोफ़ाइल में जोड़ सकते हैं',
  nameLabel: 'आपका नाम',
  namePlaceholder: 'जैसे रमेश कुमार',
  cityLabel: 'आपका शहर',
  cityPlaceholder: 'अपना शहर लिखें',
  skillsLegend: 'आप क्या काम करते हैं? (ज़रूरी नहीं)',
  skillsLimit: '{count} तक चुनें',
  skillsLimitHit: 'सिर्फ़ {count} चुन सकते हैं। पहले चुना हुआ कोई एक हटाने के लिए उस पर दबाएँ।',
  workerSubmit: 'नौकरी ढूँढना शुरू करें',
  switchToEmployer: 'स्टाफ चाहिए?',

  employerTitle: 'अपनी दुकान या कंपनी के बारे में बताइए',
  employerSubtitle: 'कागज़ात और बाकी जानकारी बाद में जोड़ सकते हैं',
  businessNameLabel: 'दुकान या कंपनी का नाम',
  businessNamePlaceholder: 'जैसे शर्मा जनरल स्टोर',
  businessCityLabel: 'शहर',
  businessTypeLegend: 'किस तरह का काम है? (ज़रूरी नहीं)',
  employerSubmit: 'स्टाफ ढूँढना शुरू करें',
  switchToWorker: 'काम ढूँढ रहे हैं?',
  creating: 'अकाउंट बना रहे हैं…',

  nameRequired: 'अपना नाम लिखें (कम से कम 2 अक्षर)',
  businessNameRequired: 'दुकान या कंपनी का नाम लिखें (कम से कम 2 अक्षर)',
  cityRequired: 'अपना शहर लिखें',
  charsLeft: 'अब {count} अक्षर और लिख सकते हैं',
  signedInAsWorker: 'यह नंबर कामगार के अकाउंट का है, इसलिए आप कामगार के रूप में लॉगिन हुए हैं। स्टाफ ढूँढने के लिए दूसरे नंबर से नया अकाउंट बनाएँ।',
  signedInAsEmployer: 'यह नंबर मालिक के अकाउंट का है, इसलिए आप मालिक के रूप में लॉगिन हुए हैं। काम ढूँढने के लिए दूसरे नंबर से नया अकाउंट बनाएँ।',

  adminTitle: 'एडमिन लॉगिन',
  adminSubtitle: 'एडमिन वाला मोबाइल नंबर डालें',

  verifyPendingTitle: 'ID की जाँच चल रही है',
  verifyPendingBody:
    'आप अभी से LocalJobs चला सकते हैं। हमारी टीम जानकारी जाँच लेगी, फिर आपकी प्रोफ़ाइल पर "सत्यापित" का निशान दिखेगा।',
  verifyApprovedTitle: 'आप सत्यापित हैं',
  verifyApprovedBody: 'आपकी प्रोफ़ाइल पर "सत्यापित" का निशान दिख रहा है।',
  verifyRejectedTitle: 'जानकारी ठीक करनी होगी',
  verifyRejectedBody: 'आपका अकाउंट चालू है। जानकारी ठीक कर दीजिए, हम फिर से जाँचेंगे।',
  verifyReasonLabel: 'कारण',
  goToDashboard: 'डैशबोर्ड पर जाएँ',
  updateProfile: 'प्रोफ़ाइल ठीक करें',

  loading: 'लोड हो रहा है',
  contactUs: 'मदद के लिए हमसे संपर्क करें',

  errors: {
    invalidPhone: 'सही 10 अंकों का मोबाइल नंबर डालें',
    phoneNotSupported: 'सिर्फ़ भारत के मोबाइल नंबर (+91) से लॉगिन हो सकता है। 6, 7, 8 या 9 से शुरू होने वाला नंबर डालें।',
    wrongCode: 'कोड गलत है। SMS देखकर दोबारा डालें',
    codeIncomplete: '6 अंक का कोड डालें',
    codeExpired: 'कोड पुराना हो गया। "दोबारा भेजें" दबाएँ',
    tooMany: 'बहुत ज़्यादा कोशिशें। कुछ देर बाद कोशिश करें',
    offline: 'इंटरनेट नहीं है। कनेक्शन जाँचें',
    suspended: 'आपका अकाउंट रोका गया है। अभी आप LocalJobs इस्तेमाल नहीं कर सकते।',
    removed: 'यह अकाउंट हटा दिया गया है। अगर आपको लगता है कि ग़लती हुई है, तो हमसे संपर्क करें।',
    validation: 'कुछ जानकारी सही नहीं है। जाँचकर दोबारा कोशिश करें',
    notAdmin: 'यह नंबर एडमिन अकाउंट नहीं है',
    sessionLost: 'लॉगिन का समय खत्म हो गया। अपना नंबर फिर से डालें',
    generic: 'कुछ गड़बड़ हुई। दोबारा कोशिश करें',
    passwordMissing: 'अपना पासवर्ड डालें',
    wrongPassword: 'मोबाइल नंबर या पासवर्ड गलत है',
    passwordLocked: 'कई बार गलत पासवर्ड डाला गया। 15 मिनट बाद कोशिश करें, या OTP से लॉगिन करें।',
    passwordExpired: 'यह पासवर्ड अब काम नहीं करता। OTP से लॉगिन करें।',
    passwordShort: 'कम से कम 8 अक्षर रखें',
    passwordHasPhone: 'पासवर्ड में अपना मोबाइल नंबर न रखें',
    passwordSame: 'टीम वाले पासवर्ड से अलग पासवर्ड चुनें',
  },
};

/** Typed, self-contained copy: the auth screens read it directly, so it is not part of the shared dictionaries. */
export const authStrings: Record<Language, AuthStrings> = { en, hi };

export type AuthErrorKey = keyof AuthStrings['errors'];

export function getAuthStrings(lang: Language): AuthStrings {
  return authStrings[lang] ?? authStrings.hi;
}

export function useAuthStrings() {
  const language = useAppStore((s) => s.language);
  return { s: getAuthStrings(language), lang: language };
}

/**
 * Fills `{slot}` placeholders in a translated sentence with text or elements, keeping the
 * language's own word order. Unknown slots are left as written.
 */
export function fillTemplate(template: string, slots: Record<string, React.ReactNode>): React.ReactNode[] {
  return template.split(/(\{\w+\})/).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    if (m && m[1] in slots) return React.createElement(React.Fragment, { key: i }, slots[m[1]]);
    return part;
  });
}

/** Text-only variant of `fillTemplate`. */
export function fillText(template: string, slots: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in slots ? String(slots[name]) : whole));
}

/** Indian digit grouping (1,240 / 12,40,000). */
export function formatCount(n: number, lang: Language): string {
  return new Intl.NumberFormat(lang === 'hi' ? 'hi-IN' : 'en-IN').format(n);
}

/** "0:27" */
export function formatSeconds(seconds: number): string {
  return `0:${String(Math.max(0, seconds)).padStart(2, '0')}`;
}
