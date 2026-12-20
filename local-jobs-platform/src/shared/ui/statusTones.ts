export type StatusKind =
  | 'application'
  | 'job'
  | 'interview'
  | 'verification'
  | 'payment'
  | 'subscription'
  | 'connection'
  | 'report';

/** green = done, amber = waiting, red = rejected/failed, blue = in progress/info, gray = neutral/closed. */
export type StatusTone = 'green' | 'amber' | 'red' | 'blue' | 'gray';

/** The canonical status sets (CONTRACTS §2 and §6 A12) and the one colour each status has everywhere. */
export const STATUS_TONES: Record<StatusKind, Record<string, StatusTone>> = {
  application: { pending: 'amber', shortlisted: 'blue', hired: 'green', rejected: 'red', withdrawn: 'gray' },
  job: { draft: 'amber', open: 'green', filled: 'blue', closed: 'gray', cancelled: 'red', rejected: 'red' },
  interview: { scheduled: 'blue', completed: 'green', cancelled: 'gray', 'no-show': 'red' },
  verification: { pending: 'amber', approved: 'green', rejected: 'red' },
  payment: { pending: 'amber', completed: 'green', failed: 'red' },
  subscription: { pending: 'amber', active: 'green', cancelled: 'gray', expired: 'gray' },
  connection: { pending: 'amber', approved: 'green', rejected: 'red' },
  report: { pending: 'amber', investigating: 'blue', reviewed: 'blue', resolved: 'green', dismissed: 'gray' },
};

export function statusTone(kind: StatusKind, status: string | null | undefined): StatusTone {
  return (status && STATUS_TONES[kind][status]) || 'gray';
}
