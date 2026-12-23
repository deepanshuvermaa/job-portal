/** Letters and digits that cannot be misheard or misread on a call (no 0/o, 1/l/i). */
const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A temporary password an admin can read out over a call. */
export function readablePassword(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => READABLE[b % READABLE.length]).join('');
}
