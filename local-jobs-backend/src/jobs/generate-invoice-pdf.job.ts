import { storePendingPdfs } from '../modules/payments/invoices.service';
import type { JobDefinition } from './types';

const BATCH = 25;

/**
 * Every minute: stores a private PDF copy of each new invoice. Without Cloudinary there is nothing
 * to store, and the download endpoint renders the PDF on demand instead.
 */
const job: JobDefinition = {
  name: 'generate-invoice-pdf',
  schedule: '* * * * *',
  period: now => now.toISOString().slice(0, 16),
  async run({ db, log }) {
    const stored = await storePendingPdfs(db, BATCH);
    if (stored > 0) log.info({ stored }, 'invoice pdfs stored');
  },
};

export default job;
