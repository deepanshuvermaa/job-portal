const IST_OFFSET_MIN = 330;
const DAY_MIN = 1440;
const MINUTE_MS = 60_000;

const minutesOf = (hhmm: string): number => {
  const [h = '0', m = '0'] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
};

/**
 * When quiet hours (IST wall clock, may wrap midnight, e.g. 21:00-08:00) end, if `now` is inside
 * them; null otherwise. IST has no daylight saving, so a fixed offset is exact.
 */
export function quietUntil(now: Date, start: string, end: string): Date | null {
  const from = minutesOf(start);
  const to = minutesOf(end);
  if (from === to) return null;
  const istMs = now.getTime() + IST_OFFSET_MIN * MINUTE_MS;
  const minuteOfDay = Math.floor(istMs / MINUTE_MS) % DAY_MIN;
  const inside = from < to ? minuteOfDay >= from && minuteOfDay < to : minuteOfDay >= from || minuteOfDay < to;
  if (!inside) return null;
  const midnightIst = Math.floor(istMs / (DAY_MIN * MINUTE_MS)) * DAY_MIN * MINUTE_MS;
  let endIst = midnightIst + to * MINUTE_MS;
  if (endIst <= istMs) endIst += DAY_MIN * MINUTE_MS;
  return new Date(endIst - IST_OFFSET_MIN * MINUTE_MS);
}
