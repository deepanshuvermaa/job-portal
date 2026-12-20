import { describe, expect, it } from 'vitest';
import { groupByDay } from './groupByDay';
import { notificationTarget } from './links';

const labels = { today: 'Today', yesterday: 'Yesterday' };
const NOW = new Date('2026-12-20T10:00:00Z'); // 15:30 IST
const item = (id: string, created_at: string) => ({ id, created_at });

describe('groupByDay', () => {
  it('groups by IST day with today and yesterday in words', () => {
    const groups = groupByDay(
      [item('a', '2026-12-20T09:00:00Z'), item('b', '2026-12-20T01:00:00Z'), item('c', '2026-12-19T12:00:00Z'), item('d', '2026-12-10T12:00:00Z')],
      'en',
      labels,
      NOW,
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Yesterday', ['c']],
      ['10 Dec 2026', ['d']],
    ]);
  });

  it('puts an item just after midnight IST on the new day, whatever the UTC date says', () => {
    // 2026-12-19T19:00Z is 00:30 IST on the 20th.
    expect(groupByDay([item('a', '2026-12-19T19:00:00Z')], 'en', labels, NOW)[0]?.label).toBe('Today');
  });

  it('returns nothing for no items', () => {
    expect(groupByDay([], 'hi', labels, NOW)).toEqual([]);
  });
});

describe('notificationTarget', () => {
  const base = { id: '1', title: 't', message: 'm', is_read: false, created_at: '' };

  it('prefers the server-chosen link', () => {
    expect(notificationTarget({ ...base, link: '/worker/applications', metadata: { job_id: 'j' } }, 'worker')).toBe('/worker/applications');
  });

  it('falls back to the ids in older rows by role', () => {
    expect(notificationTarget({ ...base, metadata: { job_id: 'j1' } }, 'worker')).toBe('/worker/jobs/j1');
    expect(notificationTarget({ ...base, data: { job_id: 'j1' } }, 'employer')).toBe('/employer/jobs/j1/applications');
    expect(notificationTarget({ ...base, metadata: { interview_id: 'i1' } }, 'employer')).toBe('/employer/interviews');
  });

  it('ignores an external or empty link', () => {
    expect(notificationTarget({ ...base, link: 'https://evil.example' }, 'worker')).toBeNull();
  });
});
