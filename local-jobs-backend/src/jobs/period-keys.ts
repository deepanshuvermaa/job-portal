import { istDate } from '../domain/ist';

const QUARTER_HOUR_MS = 15 * 60_000;

/** The 15-minute slot containing `now`, as 'YYYY-MM-DDTHH:mm' in UTC: the period of a job that runs every 15 minutes. */
export const quarterHour = (now: Date): string =>
  new Date(Math.floor(now.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS).toISOString().slice(0, 16);

/** 0 is Sunday, as in Date#getUTCDay, for the IST day containing `now`. */
export const istWeekday = (now: Date): number => new Date(`${istDate(now)}T00:00:00Z`).getUTCDay();
