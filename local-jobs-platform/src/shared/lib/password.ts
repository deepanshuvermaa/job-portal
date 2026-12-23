/** The server's rules for a new password (auth schemas `newPassword`, `assertUsablePassword`), checked before sending. */
export const PASSWORD_MAX_LENGTH = 128;
const PASSWORD_MIN_LENGTH = 8;

export type PasswordProblem = 'short' | 'phone';

/** What is wrong with a new password, or null when the server will take it. Inputs cap the length with `maxLength`. */
export function passwordProblem(password: string, phone?: string | null): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'short';
  if (phone && password.includes(phone)) return 'phone';
  return null;
}
