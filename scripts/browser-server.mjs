import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const desktop = process.env.QA_DESKTOP === '1';
const children = [];
let browser;
let closing = false;
async function close(code = 0) {
  if (closing) return;
  closing = true;
  await browser?.close().catch(() => {});
  for (const child of children.reverse()) child.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGTERM', () => close());
process.on('SIGINT', () => close());
function start(command, args) {
  const child = spawn(command, args, { stdio: 'inherit' });
  children.push(child);
  child.on('error', error => { console.error(error.message); close(1); });
  child.on('exit', () => { if (!closing) close(1); });
  return child;
}
try {
  if (desktop) {
    start('Xvfb', [':99', '-screen', '0', '1440x1000x24', '-nolisten', 'tcp']);
    for (let i = 0; i < 100 && !existsSync('/tmp/.X11-unix/X99'); i++) await sleep(100);
    if (!existsSync('/tmp/.X11-unix/X99')) throw new Error('Virtual display did not start.');
    start('x11vnc', ['-display', ':99', '-rfbport', '5900', '-localhost', '-nopw', '-forever', '-shared']);
    start('websockify', ['--web=/usr/share/novnc', '7900', '127.0.0.1:5900']);
  }
  browser = await chromium.launchServer({ headless: !desktop, host: '0.0.0.0', port: 3000, wsPath: 'playwright' });
  browser.on('close', () => { if (!closing) close(1); });
  console.log('Chromium ready; desktop=' + desktop);
} catch (error) {
  console.error(error.message);
  await close(1);
}
