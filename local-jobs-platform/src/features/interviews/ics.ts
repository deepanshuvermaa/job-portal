import type { Interview } from './api';

const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** RFC 5545 TEXT escaping: backslash, semicolon, comma and newlines. */
const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/**
 * A one-event iCalendar file for an interview, with a 2 hour reminder. The UID is the interview id, so
 * adding it twice updates the same entry instead of duplicating it.
 */
export function buildInterviewIcs(interview: Interview, summary: string, now: Date = new Date()): string {
  const start = new Date(interview.scheduled_at);
  const end = new Date(start.getTime() + interview.duration_minutes * 60_000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LocalJobs//Interview//EN',
    'BEGIN:VEVENT',
    `UID:${interview.id}@localjobs`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(summary)}`,
    ...(interview.location ? [`LOCATION:${escapeText(interview.location)}`] : []),
    ...(interview.notes ? [`DESCRIPTION:${escapeText(interview.notes)}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(summary)}`,
    'TRIGGER:-PT2H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

/** A link target for an <a download>; no Blob to revoke. */
export const icsHref = (ics: string) => `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
