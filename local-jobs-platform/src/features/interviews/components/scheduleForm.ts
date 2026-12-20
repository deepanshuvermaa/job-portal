import type { InterviewType } from '../api';

export interface ScheduleForm {
  type: InterviewType;
  date: string;
  time: string;
  duration: number;
  location: string;
  notes: string;
}

export type ScheduleErrors = Partial<Record<'date' | 'time' | 'location', string>>;

/** Returns translation keys per field; empty when the form can be submitted. */
export function validateSchedule(form: ScheduleForm, now: Date = new Date()): ScheduleErrors {
  const errors: ScheduleErrors = {};
  if (!form.date) errors.date = 'interviews.errDate';
  if (!form.time) errors.time = 'interviews.errTime';
  if (form.date && form.time && new Date(`${form.date}T${form.time}`) <= now) errors.time = 'interviews.errFuture';
  if (form.date && form.date > maxScheduleDate(now)) errors.date = 'interviews.errTooFar';
  if (form.type === 'in-person' && !form.location.trim()) errors.location = 'interviews.errLocation';
  return errors;
}

/** The server refuses interviews further out than this (E-20). */
export const MAX_DAYS_AHEAD = 90;

/** Today's date in the user's local calendar (not UTC), for the date input's `min`. */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The last date the server accepts, for the date input's `max`. */
export function maxScheduleDate(now: Date = new Date()): string {
  return localToday(new Date(now.getTime() + MAX_DAYS_AHEAD * 86_400_000));
}
