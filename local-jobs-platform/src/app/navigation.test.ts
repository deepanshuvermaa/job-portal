import { describe, expect, it } from 'vitest';
import { NAV_TABS, activeTab, isAppRoute } from './navigation';

describe('navigation', () => {
  it('shows the app nav only on signed-in app screens', () => {
    expect(isAppRoute('/worker/jobs')).toBe(true);
    expect(isAppRoute('/notifications')).toBe(true);
    for (const path of ['/', '/jobs', '/auth/phone', '/worker/signup', '/employer/verification-pending', '/terms', '/nope']) {
      expect(isAppRoute(path), path).toBe(false);
    }
  });

  it('keeps detail pages on their parent tab', () => {
    expect(activeTab(NAV_TABS.worker, '/worker/jobs/123')).toBe('/worker/jobs');
    expect(activeTab(NAV_TABS.employer, '/employer/jobs/9/applications')).toBe('/employer/jobs');
    expect(activeTab(NAV_TABS.employer, '/employer/pricing')).toBe('/employer/profile');
    expect(activeTab(NAV_TABS.worker, '/reports')).toBe('/worker/dashboard');
  });

  it('has the five tabs the brief asks for', () => {
    expect(NAV_TABS.worker.map((t) => t.labelKey)).toEqual(['nav.jobs', 'nav.applied', 'nav.saved', 'nav.alerts', 'nav.profile']);
    expect(NAV_TABS.employer.map((t) => t.labelKey)).toEqual(['nav.home', 'nav.jobs', 'nav.applicants', 'nav.findWorkers', 'nav.account']);
  });
});
