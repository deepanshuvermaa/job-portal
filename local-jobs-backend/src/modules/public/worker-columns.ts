/**
 * The worker card every employer-facing list shows: browse, suggested workers, and the start of the
 * full profile. CONTRACTS §4: no phone, documents, Aadhaar or address. Select it with the profile
 * table aliased `wp`.
 */
export const WORKER_CARD_COLUMNS = [
  'wp.user_id',
  'wp.full_name',
  'wp.city',
  'wp.state',
  'wp.skills',
  'wp.experience_years',
  'wp.photo_url',
  'wp.bio',
  'wp.minimum_salary',
  'wp.joining_days',
  'wp.verification_status',
] as const;
