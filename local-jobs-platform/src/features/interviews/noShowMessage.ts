import type { NoShowOutcome } from './api';

/** The toast after "did not come": the no-show is always noted, so the text is about the credit. */
export function noShowMessageKey({ refunded, refund_skipped }: NoShowOutcome, employerPays: boolean): string {
  if (refunded) return 'interviews.noShowRefunded';
  if (refund_skipped === 'monthly_limit') return 'interviews.noShowLimit';
  return employerPays ? 'interviews.noShowNoRefund' : 'interviews.noShowNoted';
}
