/** The notice a rejected worker or employer sees, with the next step for each reason. */
export default {
  verificationNotice: {
    title: { worker: 'Your ID check was not approved', employer: 'Your business check was not approved' },
    why: 'Why: {reason}',
    step: {
      docs_unclear: 'Upload a clearer photo of your ID and documents, then send it again.',
      details_mismatch: 'Check that your name and details match your documents, fix them, then send it again.',
      looks_like_scam: 'Check your business details and documents are real and complete, then send it again.',
      duplicate: 'This profile already exists. Contact support if you think this is a mistake.',
      default: 'Fix your details, then send your profile for review again.',
    },
    edit: 'Update my profile',
    send: 'Send for review again',
    sent: 'Sent. We will check it again soon.',
  },
};
