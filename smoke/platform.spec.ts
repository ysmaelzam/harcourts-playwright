import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

test('Alpine runner drives browser navigation, JavaScript and form submission', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://qa.invalid/', route => route.fulfill({
    contentType: 'text/html',
    body: '<html><body><form id="form"><label>Name<input id="name"></label><button>Submit</button></form><p id="result"></p><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();document.querySelector("#result").textContent="Hello "+document.querySelector("#name").value;};</script></body></html>'
  }));
  await page.goto('https://qa.invalid/');
  await page.getByLabel('Name').fill('QA');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('#result')).toHaveText('Hello QA');
  expect(await page.evaluate(() => document.querySelector('form')?.id)).toBe('form');
  expect(errors).toEqual([]);
});

test('runner intercepts browser network requests and inspects responses', async ({ page }) => {
  await page.route('https://qa.invalid/**', route => {
    if (route.request().url().endsWith('/api/status')) {
      return route.fulfill({ json: { status: 'completed' } });
    }
    return route.fulfill({ contentType: 'text/html', body: '<button onclick="fetch(\'/api/status\').then(r=>r.json()).then(r=>document.querySelector(\'p\').textContent=r.status)">Check</button><p></p>' });
  });
  await page.goto('https://qa.invalid/');
  const response = page.waitForResponse('https://qa.invalid/api/status');
  await page.getByRole('button', { name: 'Check' }).click();
  expect((await response).status()).toBe(200);
  await expect(page.locator('p')).toHaveText('completed');
});

test('browser downloads reach the Alpine runner artifact directory', async ({ page }, testInfo) => {
  const server = createServer((request, response) => {
    if (request.url === '/report.csv') {
      response.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="report.csv"' });
      response.end('country,status\nnz,completed\n');
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('<a href="/report.csv" download>Download report</a>');
    }
  });
  await new Promise<void>(resolve => server.listen(0, '0.0.0.0', resolve));
  try {
    const address = Object.values(networkInterfaces()).flat().find(entry => entry?.family === 'IPv4' && !entry.internal)?.address;
    const listener = server.address();
    if (!address || !listener || typeof listener === 'string') throw new Error('Fixture listener unavailable.');
    await page.goto('http://' + address + ':' + listener.port);
    const waiting = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download report' }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe('report.csv');
    const target = testInfo.outputPath('report.csv');
    await download.saveAs(target);
    expect(await fs.readFile(target, 'utf8')).toBe('country,status\nnz,completed\n');
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
