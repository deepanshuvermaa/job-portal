import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeFindings, uxBarFindings } from './a11y.audit';
import { FREE_LAUNCH, openAs, PAID_BILLING, type Role } from './a11y.fixtures';

/** Findings are written here (one JSON per route and language) so before/after runs can be compared. */
const OUT = process.env.A11Y_OUT ?? 'test-results/screenshots/w2e-2/axe';

/** Every in-app route, as the role that can open it, plus the landing page and a city page. */
const ROUTES: [Role | null, string][] = [
  [null, '/auth/phone'], [null, '/auth/role-select'], [null, '/terms'], [null, '/privacy'], [null, '/refund-policy'], [null, '/grievance'], [null, '/contact'], [null, '/pricing'],
  [null, '/'], [null, '/jobs'], [null, '/jobs-in-indore'], [null, '/employer/signup'], [null, '/employer/verification-pending'], [null, '/worker/signup'], [null, '/admin/login'], [null, '/no-such-page'],
  ['worker', '/worker/dashboard'], ['worker', '/worker/profile/edit'], ['worker', '/worker/jobs'], ['worker', '/worker/jobs/job-1'],
  ['worker', '/worker/applications'], ['worker', '/worker/saved-jobs'], ['worker', '/worker/job-alerts'], ['worker', '/worker/employers/e-2'],
  ['employer', '/employer/dashboard'], ['employer', '/employer/profile'], ['employer', '/employer/profile/edit'], ['employer', '/employer/jobs'],
  ['employer', '/employer/applicants'], ['employer', '/employer/jobs/job-1/applications'], ['employer', '/employer/jobs/job-1/analytics'],
  ['employer', '/employer/post-job'], ['employer', '/employer/browse-workers'], ['employer', '/employer/templates'],
  ['employer', '/employer/workers/w-2'], ['employer', '/employer/pricing'], ['employer', '/employer/interviews'],
  ['admin', '/admin/dashboard'], ['admin', '/admin/reports'], ['admin', '/admin/jobs'], ['admin', '/admin/queues'],
  ['admin', '/admin/users'], ['admin', '/admin/users/e-9'], ['admin', '/admin/audit'], ['admin', '/admin/billing'], ['admin', '/admin/reviews'],
  ['admin', '/admin/testimonials'],
  ['worker', '/account'], ['worker', '/notifications'], ['worker', '/notifications/settings'], ['worker', '/reports'],
  ['worker', '/report/job/job-1'], ['worker', '/report/user/e-9'],
];

const slug = (path: string) => path.replace(/^\//, '').replace(/[^\w]+/g, '-') || 'home';

/** Runs both audits, records the raw findings, and asserts there are none. */
async function audit(page: Page, language: string, name: string, path: string) {
  const axe = await axeFindings(page);
  const ux = await uxBarFindings(page);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${language}-${name}.png`), animations: 'disabled' });
  writeFileSync(join(OUT, `${language}-${name}.json`), JSON.stringify({ path, language, axe, ux }, null, 2));

  expect(axe, 'axe wcag2a, wcag2aa, wcag22aa').toEqual([]);
  expect(ux, 'UX bar: text >= 16px, targets >= 44px, no disabled primary, one primary per card').toEqual([]);
}

for (const language of ['hi', 'en'] as const) {
  test.describe(`a11y and UX bar at 390 px (${language})`, () => {
    for (const [role, path] of ROUTES) {
      test(`${role ?? 'signed out'} ${path}`, async ({ page }) => {
        await openAs(page, role, language, `.${path}`);
        await expect(page.locator('h1:visible, h2:visible').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await audit(page, language, slug(path), path);
      });
    }

    test('public pricing page in the free-launch state shows the banner', async ({ page }) => {
      await openAs(page, null, language, './pricing', FREE_LAUNCH);
      await expect(page.locator('#free-launch-title')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await audit(page, language, 'pricing-free-launch', '/pricing');
    });

    for (const [state, billing] of [['free launch', FREE_LAUNCH], ['paid', PAID_BILLING]] as const) {
      test(`employer pricing in the ${state} state (plans for later are not faded below AA)`, async ({ page }) => {
        await openAs(page, 'employer', language, './employer/pricing', billing);
        await expect(page.locator('#plans-title')).toBeVisible();
        await expect(page.locator('ul.grid > li.rounded-xl').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await audit(page, language, `employer-pricing-${state.replace(' ', '-')}`, '/employer/pricing');
      });
    }

    test('employer: the suggested workers tab of a job', async ({ page }) => {
      await openAs(page, 'employer', language, './employer/jobs/job-1/applications');
      await page.getByRole('button', { name: /Suggested workers|सुझाए/ }).click();
      await expect(page.getByText('Ravi Kumar')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await audit(page, language, 'employer-suggested-workers', '/employer/jobs/job-1/applications#suggested');
    });

    test('worker: the invited-you strip above the job feed', async ({ page }) => {
      await openAs(page, 'worker', language, './worker/jobs');
      await expect(page.getByRole('heading', { name: /Invited you|बुलाया/ })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await audit(page, language, 'worker-invites', '/worker/jobs');
    });

    test('form with validation errors shows the unified Field error, accessibly', async ({ page }) => {
      await openAs(page, 'employer', language, './employer/post-job');
      await page.locator('form button[type="submit"]').click();
      const alert = page.locator('form p[role="alert"]').first();
      await expect(alert).toBeVisible();
      await expect(alert.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
      await audit(page, language, 'employer-post-job-errors', '/employer/post-job');
    });
  });
}
