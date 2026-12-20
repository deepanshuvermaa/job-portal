import { describe, expect, it } from 'vitest';
import { buildInterviewIcs, icsHref } from './ics';
import type { Interview } from './api';

const interview: Interview = {
  id: 'int-1',
  application_id: 'app-1',
  job_id: 'job-1',
  interview_type: 'in-person',
  scheduled_at: '2026-12-22T05:30:00.000Z',
  duration_minutes: 45,
  location: 'Shop 4, Vijay Nagar, Indore',
  notes: 'Bring Aadhaar; licence',
  status: 'scheduled',
  worker_response: 'pending',
};

describe('buildInterviewIcs', () => {
  const ics = buildInterviewIcs(interview, 'Interview: Delivery Rider', new Date('2026-12-20T00:00:00Z'));

  it('writes UTC start and end from the slot and its duration', () => {
    expect(ics).toContain('DTSTART:20261222T053000Z');
    expect(ics).toContain('DTEND:20261222T061500Z');
  });

  it('uses CRLF lines and a stable UID so a second import updates the same entry', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('UID:int-1@localjobs');
  });

  it('escapes commas and semicolons and reminds two hours before', () => {
    expect(ics).toContain('LOCATION:Shop 4\\, Vijay Nagar\\, Indore');
    expect(ics).toContain('DESCRIPTION:Bring Aadhaar\\; licence');
    expect(ics).toContain('TRIGGER:-PT2H');
  });

  it('omits location and notes when there are none', () => {
    const bare = buildInterviewIcs({ ...interview, location: null, notes: null }, 'x');
    expect(bare).not.toContain('LOCATION');
    expect(bare).not.toContain('DESCRIPTION:Bring');
  });

  it('builds a data link', () => {
    expect(icsHref(ics).startsWith('data:text/calendar;charset=utf-8,BEGIN%3AVCALENDAR')).toBe(true);
  });
});
