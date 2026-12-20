/**
 * W2-B routes: contact unlocks and invoices. The retired connection-request routes are in
 * test/authz-matrix.test.ts as REMOVED rows.
 */
import { IDS } from '../helpers/fixtures';
import { DENY, EMPLOYER_ONLY, runAuthzMatrix, type Matrix } from '../helpers/authz';

const NO_SUCH_INVOICE = '00000000-0000-4000-8000-000000000000';
/** Owner or admin may ask; this id exists for nobody, so every allowed caller gets 404. */
const INVOICE_PDF: Matrix = { anon: 401, worker: 403, otherWorker: 403, employer: 404, otherEmployer: 404, admin: 404 };

runAuthzMatrix([
  // otherEmployer holds no such application, so the link check refuses it (400).
  { method: 'post', path: '/api/unlocks', body: { worker_id: IDS.W1, application_id: IDS.APP1 }, expect: { ...EMPLOYER_ONLY, otherEmployer: 400 } },
  // Nothing is unlocked yet for anyone, so even the right employer is refused the number.
  { method: 'get', path: `/api/unlocks/${IDS.W1}`, expect: { ...EMPLOYER_ONLY, employer: DENY, otherEmployer: DENY } },
  { method: 'get', path: '/api/unlocks', expect: EMPLOYER_ONLY },
  { method: 'get', path: '/api/payments/invoices', expect: EMPLOYER_ONLY },
  { method: 'get', path: '/api/payments/ledger', expect: EMPLOYER_ONLY },
  { method: 'get', path: `/api/payments/invoices/${NO_SUCH_INVOICE}/pdf`, expect: INVOICE_PDF },
]);
