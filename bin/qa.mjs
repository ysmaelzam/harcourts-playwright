import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { login } from '../scripts/login.mjs';

process.umask(0o077);
const args = process.argv.slice(2);
const command = args.shift() || 'smoke';
const options = { env: 'local', repeat: 1, ticket: undefined, baseUrl: undefined, grep: undefined };
function usage() {
  console.log('Commands: smoke [--repeat N] | run TICKET [--env local|staging] [--repeat N] | login [--env local|staging]');
  console.log('Optional: --base-url URL. Ticket tests belong in <ticket-folder>/tests/browser/*.spec.ts.');
}
try {
  if (command === 'help' || command === '--help') { usage(); process.exit(0); }
  if (!['smoke', 'run', 'login'].includes(command)) throw new Error('Unknown command: ' + command);
  if (command === 'run') {
    options.ticket = args.shift();
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(options.ticket || '')) throw new Error('Supply a Jira key, such as HDIG-5448.');
  }
  while (args.length) {
    const key = args.shift();
    const value = args.shift();
    if (!value || !['--env', '--repeat', '--base-url', '--grep'].includes(key)) throw new Error('Invalid option: ' + key);
    if (key === '--env') options.env = value;
    if (key === '--repeat') options.repeat = Number(value);
    if (key === '--base-url') options.baseUrl = value;
    if (key === '--grep') options.grep = value;
  }
  if (!['local', 'staging'].includes(options.env)) throw new Error('--env must be local or staging.');
  if (!Number.isInteger(options.repeat) || options.repeat < 1 || options.repeat > 100) throw new Error('--repeat must be between 1 and 100.');
  const baseUrl = options.baseUrl || process.env.QA_BASE_URL || (options.env === 'staging' ? process.env.QA_STAGING_URL : process.env.QA_LOCAL_URL);
  if (!baseUrl || !['http:', 'https:'].includes(new URL(baseUrl).protocol)) throw new Error('Set an http(s) base URL.');
  const authFile = '/auth/' + options.env + '.json';
  if (command === 'login') {
    await login({ baseUrl, authFile });
    process.exit(0);
  }
  let testDir = '/opt/qa/smoke';
  if (options.ticket) {
    const matches = fs.readdirSync('/tickets', { withFileTypes: true }).filter(entry => entry.isDirectory() && (entry.name === options.ticket || entry.name.startsWith(options.ticket + '-')));
    if (matches.length !== 1) throw new Error('Expected one Jira folder for ' + options.ticket + '; found ' + matches.length + '.');
    testDir = path.join('/tickets', matches[0].name, 'tests/browser');
    if (!fs.existsSync(testDir)) throw new Error('No browser suite yet: ' + testDir + '. See examples/ticket.spec.ts.');
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid;
  const runDir = path.join('/results', options.ticket || 'smoke', stamp);
  fs.mkdirSync(runDir, { recursive: true });
  const latest = '/results/latest';
  if (fs.existsSync(latest) && !fs.lstatSync(latest).isSymbolicLink()) throw new Error('/results/latest must be a generated symlink.');
  const next = '/results/.latest-' + process.pid;
  fs.symlinkSync(path.relative('/results', runDir), next, 'dir');
  fs.renameSync(next, latest);
  const env = { ...process.env, QA_BASE_URL: baseUrl, QA_TEST_DIR: testDir, QA_RUN_DIR: runDir };
  if (command !== 'smoke' && fs.existsSync(authFile)) env.QA_AUTH_FILE = authFile;
  else delete env.QA_AUTH_FILE;
  const metadata = { ticket: options.ticket || null, environment: command === 'smoke' ? 'synthetic-local-fixture' : options.env, repeat: options.repeat, startedAt: new Date().toISOString(), playwrightVersion: '1.65.0' };
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify(metadata, null, 2) + '\n');
  const child = spawn(process.execPath, ['/opt/qa/node_modules/playwright/cli.js', 'test', '--config=/opt/qa/playwright.config.ts', '--repeat-each=' + options.repeat, ...(options.grep ? ['--grep', options.grep] : [])], { env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  const exitCode = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => resolve(code ?? 1));
  });
  metadata.finishedAt = new Date().toISOString();
  metadata.exitCode = exitCode;
  fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify(metadata, null, 2) + '\n');
  console.log('Results: ' + runDir);
  process.exitCode = exitCode;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
