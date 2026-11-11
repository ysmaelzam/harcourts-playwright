import { test, expect } from '@playwright/test';

// Copy into _JIRA/<ticket-folder>/tests/browser/ and replace with its acceptance checks.
test('the authenticated reports page is available', async ({ page }) => {
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Generate Report', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate Report', exact: true })).toBeVisible();
});
