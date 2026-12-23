/** Reasons that have a specific next step; any other code falls back to the general one. */
const STEP_CODES = ['docs_unclear', 'details_mismatch', 'looks_like_scam', 'duplicate'];

/** Why a profile was rejected (the preset and the admin's note) and what to do next, in the reader's language. */
export function rejectionCopy(
  profile: { rejection_code?: string | null; rejection_reason?: string | null },
  t: (key: string) => string,
): { reason: string; step: string } {
  const code = profile.rejection_code;
  const preset = code ? t(`rejectionReasons.${code}`) : null;
  return {
    reason: [preset, profile.rejection_reason].filter(Boolean).join('. '),
    step: t(`verificationNotice.step.${code && STEP_CODES.includes(code) ? code : 'default'}`),
  };
}
