import { describe, expect, it } from 'vitest';
import { ADMIN_ROLES, PERMISSIONS, can } from './permissions';

describe('admin permission map', () => {
  it('gives super_admin everything', () => {
    expect(PERMISSIONS.every(p => can('super_admin', p))).toBe(true);
  });

  it('lets only super_admin delete users', () => {
    expect(ADMIN_ROLES.filter(r => can(r, 'users.delete'))).toEqual(['super_admin']);
  });

  it('keeps support away from verification, jobs, bans and the audit log', () => {
    for (const p of ['verification.decide', 'jobs.moderate', 'users.ban', 'audit.view', 'reviews.moderate'] as const) {
      expect(can('support', p), p).toBe(false);
    }
    expect(can('support', 'reports.handle')).toBe(true);
  });

  it('lets moderators decide content but not delete', () => {
    expect(can('moderator', 'jobs.moderate') && can('moderator', 'verification.decide')).toBe(true);
    expect(can('moderator', 'users.delete')).toBe(false);
  });
});
