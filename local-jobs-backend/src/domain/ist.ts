/** Indian Standard Time has no daylight saving, so a fixed offset is exact. */
const IST_OFFSET_MS = 330 * 60_000;

const shifted = (at: Date) => new Date(at.getTime() + IST_OFFSET_MS);

/** 'YYYY-MM-DD' of the IST calendar day containing `at`. */
export const istDate = (at: Date): string => shifted(at).toISOString().slice(0, 10);

/** 'YYYY-MM' of the IST month containing `at`. */
export const istMonth = (at: Date): string => istDate(at).slice(0, 7);
