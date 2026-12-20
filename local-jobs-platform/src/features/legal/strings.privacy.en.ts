/** Privacy policy and refund policy. Each statement matches what the product does today. */
export default {
  privacy: {
    collect: {
      title: 'What we collect',
      body: 'Workers: name, mobile number, city and pincode, skills, experience, expected pay, photo, résumé, bio and, for ID check, your Aadhaar front and back photos. We keep only the last 4 digits of the Aadhaar number; the full number is never stored.\n\nEmployers: business name, address, city, GST and PAN numbers, business documents, logo and the jobs you post.\n\nEveryone: your applications, interviews, notifications, reports and reviews, your language, your notification choices and the date you accepted these terms. If you allow phone notifications, we keep a token for your phone. We also count how many times a job was viewed.',
    },
    use: {
      title: 'Why we use it',
      body: 'To log you in, show you jobs and workers nearby, check that employers and workers are genuine, send you notifications, sell and bill credits, and keep the platform safe from scams.',
    },
    share: {
      title: 'Who can see what',
      body: 'An approved worker profile can be found by employers: name, city, skills, experience, photo, bio and pay expectation. Your Aadhaar and documents are never shown to employers. Your phone number is shown to an employer only after they unlock your contact or schedule an interview with you.\n\nA job shows the business name, area and verified badge. Employer contact details are not shown on the job.\n\nWe use these services to run LocalJobs: Firebase (login and phone notifications), Cloudinary (photos and documents), Razorpay (payments), MSG91 (SMS) and WhatsApp messaging for people who agreed to it. We do not sell your data.',
    },
    documents: {
      title: 'Your documents',
      body: 'Aadhaar, PAN, GST, licence and résumé files are stored privately. Only you and LocalJobs admins can open them, through a link that stops working after 5 minutes. Admin actions are recorded in an audit log.',
    },
    notify: {
      title: 'Notifications',
      body: 'We send updates inside the app and, if you allow it, as phone notifications. We send WhatsApp messages only if you said yes. Interview and hiring updates can also come by SMS if you keep that on. You can change all of this in your notification settings.',
    },
    device: {
      title: 'On your phone',
      body: 'The app keeps your login and your language choice on your device so you do not have to sign in again. Logging out clears them.',
    },
    keep: {
      title: 'How long we keep it',
      body: 'Job view records are deleted after 90 days.\n\nWhen you delete your account it disappears from the app at once. After 30 days we erase your name, phone number, address, documents, photos, bio and notifications. Payments, invoices and credit records are kept because tax law requires it, for [FINANCIAL_RETENTION_YEARS] years, without your personal details. Reports about misuse are kept as evidence.',
    },
    rights: {
      title: 'Your choices',
      body: 'In the Account screen you can download a copy of your data and delete your account. You can also ask to correct your information or withdraw consent by writing to the grievance officer.',
    },
    contact: {
      title: 'Who is responsible',
      body: '[COMPANY_NAME], [COMPANY_ADDRESS]. Questions about your data: see the Grievance page.',
    },
  },
  refund: {
    credits: {
      title: 'When credits are added',
      body: 'Credits are added as soon as your payment is confirmed. If you close the app after paying, the credits still arrive: we get the confirmation from the payment provider.',
    },
    failed: {
      title: 'Money was cut but no credits came',
      body: 'Write to the grievance officer with the payment ID from your bank or UPI message. We check it and either add the credits or return the money within [PAYMENT_FAILURE_RESOLUTION_DAYS] days.',
    },
    noshow: {
      title: 'Worker did not come to the interview',
      body: 'If a worker does not come to an interview you scheduled, mark it as a no-show within 48 hours after the time. You get that credit back once per worker. This works up to 2 times in a month.',
    },
    plans: {
      title: 'Plans',
      body: 'A paid plan runs for 30 days and then ends. Credits that come with a plan are credits like any other.',
    },
    money: {
      title: 'Getting money back',
      body: 'Credits that were used to unlock a contact or schedule an interview are not returned, except for a no-show as above. Scheduling an interview unlocks the worker’s contact, so cancelling it does not return the credit. Rules for returning money for unused credits: [MONEY_REFUND_RULE].',
    },
  },
};
