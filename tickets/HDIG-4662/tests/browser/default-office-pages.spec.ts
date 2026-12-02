import { expect, test } from '@playwright/test';
import fs from 'node:fs';

test.use({ storageState: { cookies: [], origins: [] } });

test('CMS lists both published office pages when switching between Production and Staging', async ({ page, baseURL }) => {
  const fixture = JSON.parse(fs.readFileSync('/run/hdig-4662-pages.json', 'utf-8'));
  const { office, domain } = fixture;
  const user = {
    uuid: 'qa-user', name: 'Local QA', email: 'qa@example.test', token: 'synthetic-qa',
    office, pinned_office: office, domain, domains: [domain], read_updates: true,
    role: { name: 'super-admin', security_level: 1000 },
    sub_role: { security_level: 0 }, team_member: null,
  };
  const browsersHosts = new URL(baseURL!).host;
  const pageRequests: string[] = [];
  await page.addInitScript(({ user, office, domain }) => {
    localStorage.setItem('tokyoAuth', btoa(JSON.stringify(user)));
    localStorage.setItem('tokyoDomain', JSON.stringify(domain));
    localStorage.setItem('tokyoPinnedOffice', JSON.stringify(office));
  }, { user, office, domain });

  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/') && route.request().method() === 'GET') {
      const success = (data: unknown) => route.fulfill({ json: { status: 'success', data } });
      if (url.pathname === '/api/pages') {
        expect(url.searchParams.get('office_id')).toBe(office.uuid);
        const environment = url.searchParams.get('environment')!;
        pageRequests.push(environment);
        return success(fixture.pages[environment]);
      }
      if (url.pathname === '/api/offices/' + office.uuid) return success(office);
      if (url.pathname === '/api/auth/profile') return success(user);
      return success([]);
    }
    if (url.host === browsersHosts && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });

  await page.goto('/offices/' + office.uuid + '/pages');
  const toggle = page.locator('#selectEnvironment');
  const toggleLabel = page.locator('label[for="selectEnvironment"]');
  const homepage = page.getByRole('row').filter({ hasText: 'Front Page' });
  const policy = page.getByRole('row').filter({ hasText: 'Privacy Policy' });
  async function assertPages(environment: 'production' | 'staging') {
    const ids = Object.fromEntries(fixture.pages[environment].map((row: { slug: string; uuid: string }) => [row.slug, row.uuid]));
    await expect(homepage).toContainText('Published');
    await expect(policy).toContainText('Published');
    await expect(homepage.getByRole('button', { name: 'Actions' })).toHaveAttribute('id', ids['/'] as string);
    await expect(policy.getByRole('button', { name: 'Actions' })).toHaveAttribute('id', ids['privacy-policy'] as string);
  }

  await expect(toggle).toBeChecked();
  await assertPages('production');
  await toggleLabel.click();
  await expect(toggle).not.toBeChecked();
  await assertPages('staging');
  await page.screenshot({ path: test.info().outputPath('staging-pages.png'), fullPage: true });
  await toggleLabel.click();
  await expect(toggle).toBeChecked();
  await assertPages('production');
  expect(pageRequests).toEqual(['production', 'staging', 'production']);
});
