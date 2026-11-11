import { chromium } from 'playwright';
import fs from 'node:fs';
import readline from 'node:readline/promises';

export async function login({ baseUrl, authFile }) {
  if (!process.stdin.isTTY) throw new Error('Login requires an interactive terminal: use ./qa login.');
  const endpoint = process.env.PW_TEST_CONNECT_WS_ENDPOINT;
  if (!endpoint) throw new Error('No browser server configured.');
  const browser = await chromium.connect(endpoint);
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    console.log('Open http://127.0.0.1:' + (process.env.QA_DESKTOP_PORT || '7900') + '/vnc.html?autoconnect=1&resize=scale');
    console.log('Complete SSO/MFA in that browser and navigate to an authenticated application page.');
    await terminal.question('Then press Enter here to save the session privately: ');
    if (new URL(page.url()).origin !== new URL(baseUrl).origin) throw new Error('The browser is still outside the application; finish sign-in before saving.');
    const target = authFile + '.tmp';
    await context.storageState({ path: target, indexedDB: true });
    fs.chmodSync(target, 0o600);
    fs.renameSync(target, authFile);
    console.log('Session saved. Tests can reuse it until it expires.');
  } finally {
    terminal.close();
    await context.close();
    await browser.close();
  }
}
