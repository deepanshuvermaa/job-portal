/**
 * The single template registry: for every NotificationCatalog key, the EN and HI text, the
 * WhatsApp template (name and ordered variables), the allowed channels and the deep link.
 * The mapped type fails to compile when a catalog key has no template, and templates.test.ts
 * fails when the catalog gains a key this file lacks.
 */
import type { NotificationCatalog, NotificationTemplate } from './catalog';
import { rejectionText } from '../../domain/rejection-reasons';
import { formatIst, formatRupees } from './text-format';
import type { Language, RenderedMessage } from './types';

export type UserRole = 'worker' | 'employer' | 'admin';
type Text = { title: string; body: string };

interface TemplateDef<P> {
  /** `smsFallback` is only set for interview and hire templates (the SMS spend is worth it). */
  channels: { whatsapp: boolean; push: boolean; smsFallback: boolean };
  /** Not subject to quiet hours: a reminder two hours before is useless in the morning. */
  ignoresQuietHours?: boolean;
  whatsapp: { name: string; variables: (p: P, lang: Language) => string[] } | null;
  en: (p: P) => Text;
  hi: (p: P) => Text;
  link: (p: P, role: UserRole) => string;
}

type Registry = { [K in NotificationTemplate]: TemplateDef<NotificationCatalog[K]> };

const HOME: Record<UserRole, string> = { worker: '/worker/dashboard', employer: '/employer/dashboard', admin: '/admin/dashboard' };
const roleHome = (_p: unknown, role: UserRole) => HOME[role];
const myApplications = (_p: unknown, role: UserRole) => (role === 'employer' ? '/employer/applicants' : '/worker/applications');
const myInterviews = (_p: unknown, role: UserRole) => (role === 'employer' ? '/employer/interviews' : '/worker/applications');

const MESSAGES = {
  chat: { whatsapp: true, push: true, smsFallback: false },
  urgent: { whatsapp: true, push: true, smsFallback: true },
  /** In-app and push only: not worth a paid WhatsApp template or an SMS. */
  nudge: { whatsapp: false, push: true, smsFallback: false },
};

/** One decimal under 10 km ("3.4"), whole kilometres above, never "3.0". */
const kmText = (km: number) => (km < 10 ? String(Math.round(km * 10) / 10) : String(Math.round(km)));
/** Under a kilometre (same locality, or both pinned to the city centre) reads "near you", not "0 km". */
const NEAR_KM = 1;
const isNear = (km: number) => km < NEAR_KM;
const awayEn = (p: { distanceKm: number | null }) =>
  p.distanceKm === null ? '' : isNear(p.distanceKm) ? ', near you' : `, ${kmText(p.distanceKm)} km away`;
const awayHi = (p: { distanceKm: number | null }) =>
  p.distanceKm === null ? '' : isNear(p.distanceKm) ? ', आपके पास' : `, ${kmText(p.distanceKm)} किमी दूर`;
const distanceVariable = (km: number | null, lang: string) => {
  if (km === null) return '-';
  if (isNear(km)) return lang === 'hi' ? 'आपके पास' : 'near you';
  return `${kmText(km)} ${lang === 'hi' ? 'किमी' : 'km'}`;
};

const RESPONSE_EN = { accepted: 'accepted', declined: 'declined', reschedule_requested: 'asked to reschedule' } as const;
/** Completes "<worker> ने <job> के इंटरव्यू के लिए …". */
const RESPONSE_HI = { accepted: 'हाँ कह दी है', declined: 'मना कर दिया है', reschedule_requested: 'दूसरा समय माँगा है' } as const;

/** What each kind of removed media is called to the person who lost it. */
const MEDIA_NAME = {
  photo: { en: 'photo', hi: 'फ़ोटो' },
  voice: { en: 'voice message', hi: 'आवाज़ वाला संदेश' },
  document: { en: 'document', hi: 'दस्तावेज़' },
} as const;

/** Trailing spaces and sentence marks a person typed at the end of a note, place or reason. */
const TRAILING_STOP = /[\s.।!?]+$/u;
/** Text someone typed (an employer's note), in quotes so the sentence after it cannot run into it. */
const quoted = (text: string) => `"${text.trim().replace(TRAILING_STOP, '')}"`;
/** A place someone typed, without its own full stop, for the middle of a sentence. */
const bare = (text: string) => text.trim().replace(TRAILING_STOP, '');
/** Ends a reason with the language's full stop ("." or "।") unless it already ends a sentence. */
const endSentence = (text: string, lang: Language) => {
  const trimmed = text.trim();
  return /[.।!?]$/u.test(trimmed) ? trimmed : `${trimmed}${lang === 'hi' ? '।' : '.'}`;
};

export const TEMPLATES: Registry = {
  application_received: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_received', variables: p => [p.workerName, p.jobTitle] },
    en: p => ({ title: 'New application', body: `${p.workerName} applied for ${p.jobTitle}.` }),
    hi: p => ({ title: 'नया आवेदन', body: `${p.workerName} ने ${p.jobTitle} के लिए अप्लाई किया है।` }),
    link: (p, role) => (role === 'employer' ? `/employer/jobs/${p.jobId}/applications` : '/worker/applications'),
  },
  application_shortlisted: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_shortlisted', variables: p => [p.employerName, p.jobTitle] },
    en: p => ({ title: 'You are shortlisted', body: `${p.employerName} shortlisted you for ${p.jobTitle}.` }),
    hi: p => ({ title: 'आप शॉर्टलिस्ट हुए', body: `${p.employerName} ने ${p.jobTitle} के लिए आपको शॉर्टलिस्ट किया है।` }),
    link: myApplications,
  },
  application_closed: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_closed', variables: p => [p.jobTitle] },
    en: p => ({
      title: 'Application closed',
      body: p.reason === 'job_filled'
        ? `${p.jobTitle} has been filled. Keep applying, new jobs come in every day.`
        : p.reason === 'job_closed'
          ? `The employer closed ${p.jobTitle}, so your application is closed. Keep applying, new jobs come in every day.`
          : p.reason === 'admin_removed'
            ? `LocalJobs closed your application for ${p.jobTitle}. Keep applying, new jobs come in every day.`
            : `${p.jobTitle} is no longer available, so your application is closed.`,
    }),
    hi: p => ({
      title: 'आवेदन बंद हुआ',
      body: p.reason === 'job_filled'
        ? `${p.jobTitle} की जगह भर गई है। दूसरी नौकरियों के लिए अप्लाई करते रहें।`
        : p.reason === 'job_closed'
          ? `मालिक ने ${p.jobTitle} की नौकरी बंद कर दी है, इसलिए आपका आवेदन बंद हो गया। दूसरी नौकरियों के लिए अप्लाई करते रहें।`
          : p.reason === 'admin_removed'
            ? `LocalJobs ने ${p.jobTitle} का आपका आवेदन बंद कर दिया है। दूसरी नौकरियों के लिए अप्लाई करते रहें।`
            : `${p.jobTitle} अब उपलब्ध नहीं है, इसलिए आपका आवेदन बंद कर दिया गया है।`,
    }),
    link: myApplications,
  },
  application_rejected: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_rejected', variables: p => [p.employerName, p.jobTitle] },
    en: p => ({
      title: 'Application not selected',
      body: `${p.employerName} did not select you for ${p.jobTitle}.${p.note ? ` Their note: ${quoted(p.note)}.` : ''} Keep applying, new jobs come in every day.`,
    }),
    hi: p => ({
      title: 'आवेदन आगे नहीं बढ़ा',
      body: `${p.employerName} ने ${p.jobTitle} के लिए आपको नहीं चुना।${p.note ? ` उनका संदेश: ${quoted(p.note)}।` : ''} दूसरी नौकरियों के लिए अप्लाई करते रहें।`,
    }),
    link: myApplications,
  },
  application_withdrawn: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_withdrawn', variables: p => [p.workerName, p.jobTitle] },
    en: p => ({ title: 'Application withdrawn', body: `${p.workerName} withdrew the application for ${p.jobTitle}. Any interview with them is cancelled.` }),
    hi: p => ({ title: 'आवेदन वापस लिया गया', body: `${p.workerName} ने ${p.jobTitle} का आवेदन वापस ले लिया है। उनके साथ तय इंटरव्यू रद्द हो गया है।` }),
    link: (p, role) => (role === 'employer' ? `/employer/jobs/${p.jobId}/applications` : '/worker/applications'),
  },
  hire_offer_lapsed: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_hire_offer_lapsed', variables: p => [p.workerName, p.jobTitle] },
    en: p => ({ title: 'Hire offer expired', body: `${p.workerName} did not answer your hire offer for ${p.jobTitle} in 7 days. You can offer again or pick someone else.` }),
    hi: p => ({ title: 'नौकरी का ऑफर खत्म हुआ', body: `${p.workerName} ने ${p.jobTitle} के ऑफर का 7 दिन में जवाब नहीं दिया। आप दोबारा ऑफर दे सकते हैं या किसी और को चुन सकते हैं।` }),
    link: (p, role) => (role === 'employer' ? `/employer/jobs/${p.jobId}/applications` : '/worker/applications'),
  },
  contact_unlocked: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_contact_unlocked', variables: p => [p.employerName] },
    en: p => ({ title: 'An employer can contact you', body: `${p.employerName} unlocked your contact and may call you.` }),
    hi: p => ({ title: 'एक मालिक आपसे बात करना चाहते हैं', body: `${p.employerName} ने आपका नंबर देखा है और आपको कॉल कर सकते हैं।` }),
    link: myApplications,
  },
  interview_scheduled: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_interview_scheduled', variables: (p, lang) => [p.employerName, p.jobTitle, formatIst(p.scheduledAt, lang), p.location ?? '-'] },
    en: p => ({ title: 'Interview scheduled', body: `${p.employerName}: ${p.jobTitle} on ${formatIst(p.scheduledAt, 'en')}${p.location ? ` at ${bare(p.location)}` : ''}.` }),
    hi: p => ({ title: 'इंटरव्यू तय हुआ', body: `${p.employerName}: ${p.jobTitle}, ${formatIst(p.scheduledAt, 'hi')}${p.location ? `, जगह: ${bare(p.location)}` : ''}।` }),
    link: myInterviews,
  },
  interview_cancelled: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_interview_cancelled', variables: p => [p.employerName, p.jobTitle] },
    en: p => ({ title: 'Interview cancelled', body: `${p.employerName} cancelled the ${p.jobTitle} interview. You don't need to go.` }),
    hi: p => ({ title: 'इंटरव्यू रद्द हुआ', body: `${p.employerName} ने ${p.jobTitle} का इंटरव्यू रद्द कर दिया है। आपको जाने की ज़रूरत नहीं है।` }),
    link: myInterviews,
  },
  interview_reminder_24h: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_interview_reminder_24h', variables: (p, lang) => [p.jobTitle, formatIst(p.scheduledAt, lang)] },
    en: p => ({ title: 'Interview tomorrow', body: `Your ${p.jobTitle} interview is on ${formatIst(p.scheduledAt, 'en')}.` }),
    hi: p => ({ title: 'कल इंटरव्यू है', body: `${p.jobTitle} का इंटरव्यू ${formatIst(p.scheduledAt, 'hi')} को है।` }),
    link: myInterviews,
  },
  interview_reminder_2h: {
    channels: MESSAGES.urgent,
    ignoresQuietHours: true,
    whatsapp: { name: 'lj_interview_reminder_2h', variables: (p, lang) => [p.jobTitle, formatIst(p.scheduledAt, lang)] },
    en: p => ({ title: 'Interview in 2 hours', body: `Your ${p.jobTitle} interview starts at ${formatIst(p.scheduledAt, 'en')}.` }),
    hi: p => ({ title: '2 घंटे में इंटरव्यू', body: `${p.jobTitle} का इंटरव्यू ${formatIst(p.scheduledAt, 'hi')} पर शुरू होगा।` }),
    link: myInterviews,
  },
  interview_response: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_interview_response', variables: (p, lang) => [p.workerName, p.jobTitle, (lang === 'hi' ? RESPONSE_HI : RESPONSE_EN)[p.response]] },
    en: p => ({ title: 'Interview reply', body: `${p.workerName} ${RESPONSE_EN[p.response]} the ${p.jobTitle} interview.` }),
    hi: p => ({ title: 'इंटरव्यू का जवाब', body: `${p.workerName} ने ${p.jobTitle} के इंटरव्यू के लिए ${RESPONSE_HI[p.response]}।` }),
    link: myInterviews,
  },
  hire_confirm_request: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_hire_confirm_request', variables: p => [p.jobTitle] },
    en: p => ({ title: 'Confirm the hire', body: `The other side said yes to the ${p.jobTitle} hire. Say yes too to make it final.` }),
    hi: p => ({ title: 'नौकरी पक्की करने के लिए हाँ कहें', body: `${p.jobTitle} की नौकरी के लिए दूसरी तरफ़ से हाँ आ गई है। आप भी हाँ कहें, तब नौकरी पक्की होगी।` }),
    link: myApplications,
  },
  hired: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_hired', variables: p => [p.jobTitle] },
    en: p => ({ title: 'Hire confirmed', body: `Both sides confirmed: ${p.jobTitle}. All the best!` }),
    hi: p => ({ title: 'नौकरी पक्की हुई', body: `दोनों ओर से पुष्टि हो गई: ${p.jobTitle}। शुभकामनाएँ!` }),
    link: myApplications,
  },
  job_expired: {
    channels: MESSAGES.nudge,
    whatsapp: null,
    en: p => ({ title: 'Your job post has closed', body: `${p.jobTitle} reached its end date and is now closed. If you still need people, tap "Open again" in My jobs.` }),
    hi: p => ({ title: 'आपकी नौकरी की पोस्ट बंद हो गई', body: `${p.jobTitle} की आख़िरी तारीख़ निकल गई, इसलिए यह बंद हो गई है। अगर अभी भी लोग चाहिए, तो "मेरी नौकरियाँ" में "फिर से खोलें" दबाएँ।` }),
    link: () => '/employer/jobs',
  },
  review_prompt: {
    channels: MESSAGES.nudge,
    whatsapp: null,
    en: p => ({ title: 'How did it go?', body: `Rate your experience with ${p.jobTitle}. It helps others choose well.` }),
    hi: p => ({ title: 'अनुभव कैसा रहा?', body: `${p.jobTitle} के लिए स्टार देकर बताएँ। इससे दूसरों को सही चुनाव करने में मदद मिलती है।` }),
    link: myApplications,
  },
  job_alert_digest: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_alert_digest', variables: p => [String(p.count), p.city] },
    en: p => ({ title: 'New jobs for you', body: `${p.count} new jobs in ${p.city} match your alert.` }),
    hi: p => ({ title: 'आपके लिए नई नौकरियाँ', body: `${p.city} में आपके अलर्ट से मेल खाती ${p.count} नई नौकरियाँ हैं।` }),
    link: () => '/worker/jobs',
  },
  job_alert_instant: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_alert_instant', variables: (p, lang) => [p.jobTitle, p.city, distanceVariable(p.distanceKm, lang)] },
    en: p => ({ title: 'New job for you', body: `${p.jobTitle} in ${p.city}${awayEn(p)}.` }),
    hi: p => ({ title: 'आपके लिए नई नौकरी', body: `${p.jobTitle}, ${p.city}${awayHi(p)}।` }),
    link: p => `/worker/jobs/${p.jobId}`,
  },
  job_invite: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_invite', variables: p => [p.employerName, p.jobTitle, p.city] },
    en: p => ({ title: `${p.employerName} invited you`, body: `${p.employerName} thinks you fit ${p.jobTitle} in ${p.city}. Open it and apply.` }),
    hi: p => ({ title: `${p.employerName} ने आपको बुलाया है`, body: `${p.employerName} को लगता है कि आप ${p.city} में ${p.jobTitle} के लिए ठीक हैं। देखें और अप्लाई करें।` }),
    link: p => `/worker/jobs/${p.jobId}`,
  },
  job_approved: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_approved', variables: p => [p.jobTitle] },
    en: p => ({ title: 'Your job is live', body: `${p.jobTitle} is now live. Workers can see it and apply.` }),
    hi: p => ({ title: 'आपकी नौकरी अब दिख रही है', body: `${p.jobTitle} अब कामगारों को दिख रही है। वे इसके लिए अप्लाई कर सकते हैं।` }),
    link: p => `/employer/jobs/${p.jobId}/applications`,
  },
  job_admin_update: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_admin_update', variables: (p, lang) => [p.jobTitle, p.action, rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      const what = { closed: 'was closed by LocalJobs', reopened: 'was opened again by LocalJobs', filled: 'was marked as filled by LocalJobs', restored: 'is live again, LocalJobs put it back', edited: 'was corrected by LocalJobs' }[p.action];
      return { title: 'Your job was updated', body: `${p.jobTitle} ${what}.${why ? ` ${endSentence(why, 'en')}` : ''}` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      const what = { closed: 'LocalJobs ने बंद कर दी है', reopened: 'LocalJobs ने फिर से खोल दी है', filled: 'LocalJobs ने भरी हुई मार्क कर दी है', restored: 'LocalJobs ने फिर से चालू कर दी है', edited: 'में LocalJobs ने सुधार किया है' }[p.action];
      return { title: 'आपकी नौकरी में बदलाव हुआ', body: `${p.jobTitle} ${what}।${why ? ` ${endSentence(why, 'hi')}` : ''}` };
    },
    link: () => '/employer/jobs',
  },
  interview_cancelled_by_admin: {
    channels: MESSAGES.urgent,
    whatsapp: { name: 'lj_interview_cancelled_admin', variables: (p, lang) => [p.otherName, p.jobTitle, rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Interview cancelled', body: `LocalJobs cancelled the ${p.jobTitle} interview with ${p.otherName}.${why ? ` ${endSentence(why, 'en')}` : ''} No need to go.` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'इंटरव्यू रद्द हुआ', body: `${p.otherName} के साथ ${p.jobTitle} का इंटरव्यू LocalJobs ने रद्द कर दिया है।${why ? ` ${endSentence(why, 'hi')}` : ''} जाने की ज़रूरत नहीं है।` };
    },
    link: myInterviews,
  },
  application_reopened: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_application_reopened', variables: p => [p.jobTitle] },
    en: p => ({ title: 'Application open again', body: `Your application for ${p.jobTitle} is open again. The employer can see it.` }),
    hi: p => ({ title: 'आवेदन फिर से चालू', body: `${p.jobTitle} का आपका आवेदन फिर से चालू कर दिया गया है। मालिक इसे देख सकते हैं।` }),
    link: myApplications,
  },
  job_rejected: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_job_rejected', variables: (p, lang) => [p.jobTitle, rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Job not approved', body: why ? `${p.jobTitle} was not approved: ${endSentence(why, 'en')}` : `${p.jobTitle} was not approved. Please check the details and post it again.` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'नौकरी मंज़ूर नहीं हुई', body: why ? `${p.jobTitle} मंज़ूर नहीं हुई: ${endSentence(why, 'hi')}` : `${p.jobTitle} मंज़ूर नहीं हो पाई। जानकारी ठीक करके नौकरी दोबारा डालें।` };
    },
    link: () => '/employer/jobs',
  },
  payment_receipt: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_payment_receipt', variables: (p, lang) => [p.invoiceNo, formatRupees(p.totalPaise, lang), String(p.credits)] },
    en: p => ({ title: 'Payment received', body: `${formatRupees(p.totalPaise, 'en')} received, ${p.credits} credits added. Invoice ${p.invoiceNo}.` }),
    hi: p => ({ title: 'भुगतान मिल गया', body: `${formatRupees(p.totalPaise, 'hi')} मिले, ${p.credits} क्रेडिट जुड़ गए। इनवॉइस ${p.invoiceNo}।` }),
    link: () => '/employer/pricing',
  },
  account_verified: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_account_verified', variables: () => [] },
    en: () => ({ title: 'Account verified', body: 'Your account is verified. You can use everything on LocalJobs.' }),
    hi: () => ({ title: 'अकाउंट सत्यापित हो गया', body: 'आपका अकाउंट सत्यापित हो गया है। अब आप LocalJobs की सारी सुविधाएँ इस्तेमाल कर सकते हैं।' }),
    link: roleHome,
  },
  account_rejected: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_account_rejected', variables: (p, lang) => [rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Verification not approved', body: why ? `We could not verify your account: ${endSentence(why, 'en')}` : 'We could not verify your account. Please check your details and try again.' };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'सत्यापन नहीं हो पाया', body: why ? `आपका अकाउंट सत्यापित नहीं हो सका: ${endSentence(why, 'hi')}` : 'आपका अकाउंट सत्यापित नहीं हो सका। जानकारी ठीक करके फिर से भेजें।' };
    },
    link: roleHome,
  },
  report_resolved: {
    channels: MESSAGES.chat,
    whatsapp: {
      name: 'lj_report_resolved',
      variables: (p, lang) => [p.outcome === 'acted' ? (lang === 'hi' ? 'कार्रवाई कर दी गई है' : 'action has been taken') : lang === 'hi' ? 'जाँच पूरी हुई' : 'it was reviewed'],
    },
    en: p => ({
      title: 'Update on your report',
      body: p.outcome === 'acted' ? "Thanks, we've acted on your report." : "Thanks for your report. We looked into it and found nothing that needs action.",
    }),
    hi: p => ({
      title: 'आपकी रिपोर्ट पर अपडेट',
      body: p.outcome === 'acted' ? 'धन्यवाद, हमने आपकी रिपोर्ट पर कार्रवाई कर दी है।' : 'आपकी रिपोर्ट के लिए धन्यवाद। हमने जाँच की, अभी किसी कार्रवाई की ज़रूरत नहीं मिली।',
    }),
    link: () => '/reports',
  },
  posting_suspended: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_posting_suspended', variables: (p, lang) => [rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Posting jobs is paused', body: `${why ? `Posting jobs is paused on your account: ${endSentence(why, 'en')}` : 'Posting jobs is paused on your account.'} Your jobs are hidden for now. Please contact support.` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'नौकरी डालना रुका हुआ है', body: `${why ? `आपके अकाउंट पर नौकरी डालना रोक दिया गया है: ${endSentence(why, 'hi')}` : 'आपके अकाउंट पर नौकरी डालना रोक दिया गया है।'} आपकी नौकरियाँ अभी नहीं दिखेंगी। सपोर्ट से बात करें।` };
    },
    link: roleHome,
  },
  posting_restored: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_posting_restored', variables: () => [] },
    en: () => ({ title: 'Posting jobs is back on', body: 'You can post jobs again, and your jobs are visible to workers.' }),
    hi: () => ({ title: 'नौकरी डालना फिर चालू', body: 'आप फिर से नौकरी डाल सकते हैं। आपकी नौकरियाँ कामगारों को फिर दिखेंगी।' }),
    link: roleHome,
  },
  contact_revoked: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_contact_revoked', variables: (p, lang) => [p.workerName, p.refunded ? (lang === 'hi' ? 'क्रेडिट वापस मिल गया' : 'credit returned') : '-'] },
    en: p => ({ title: 'Contact removed', body: `Our team removed your access to ${p.workerName}'s phone number.${p.refunded ? ' Your credit was returned.' : ''}` }),
    hi: p => ({ title: 'संपर्क हटा दिया गया', body: `हमारी टीम ने ${p.workerName} का फ़ोन नंबर आपसे हटा दिया है।${p.refunded ? ' आपका क्रेडिट वापस कर दिया गया है।' : ''}` }),
    link: roleHome,
  },
  media_removed: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_media_removed', variables: (p, lang) => [MEDIA_NAME[p.kind][lang], rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Removed from your profile', body: `Our team removed your ${MEDIA_NAME[p.kind].en} from your profile${why ? `: ${endSentence(why, 'en')}` : '.'} You can add a new one.` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'प्रोफ़ाइल से हटाया गया', body: `हमारी टीम ने आपकी प्रोफ़ाइल से ${MEDIA_NAME[p.kind].hi} हटा दिया है${why ? `: ${endSentence(why, 'hi')}` : '।'} आप नया डाल सकते हैं।` };
    },
    link: (_p, role) => (role === 'employer' ? '/employer/profile' : '/worker/profile/edit'),
  },
  verification_reset: {
    channels: MESSAGES.chat,
    whatsapp: { name: 'lj_verification_reset', variables: (p, lang) => [rejectionText(p.reasonCode, p.reason, lang) ?? '-'] },
    en: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'en');
      return { title: 'Please send your details again', body: `${why ? `We need your documents again: ${endSentence(why, 'en')}` : 'We need your documents again.'} Open your profile, check them and send them for review.` };
    },
    hi: p => {
      const why = rejectionText(p.reasonCode, p.reason, 'hi');
      return { title: 'जानकारी फिर से भेजें', body: `${why ? `हमें आपके दस्तावेज़ दोबारा चाहिए: ${endSentence(why, 'hi')}` : 'हमें आपके दस्तावेज़ दोबारा चाहिए।'} अपनी प्रोफ़ाइल खोलकर देखें और जाँच के लिए भेजें।` };
    },
    link: (_p, role) => (role === 'employer' ? '/employer/profile' : '/worker/profile/edit'),
  },
  generic_notice: {
    channels: { whatsapp: false, push: true, smsFallback: false },
    whatsapp: null,
    // Callers wrote this text once; it is shown as written in both languages.
    en: p => ({ title: p.title, body: p.message }),
    hi: p => ({ title: p.title, body: p.message }),
    link: (p, role) => p.link ?? HOME[role],
  },
};

export function definitionOf(template: string): TemplateDef<never> | null {
  return Object.prototype.hasOwnProperty.call(TEMPLATES, template) ? (TEMPLATES[template as NotificationTemplate] as unknown as TemplateDef<never>) : null;
}

/** Renders a stored outbox row. Throws for an unknown template: a code bug, not something to retry. */
export function render(template: string, params: unknown, lang: Language, role: UserRole): RenderedMessage {
  const def = definitionOf(template);
  if (!def) throw new Error(`No notification template named ${template}`);
  const p = params as never;
  const text = def[lang](p);
  return {
    template,
    ...text,
    link: def.link(p, role),
    whatsapp: def.whatsapp ? { name: def.whatsapp.name, variables: def.whatsapp.variables(p, lang) } : null,
  };
}
