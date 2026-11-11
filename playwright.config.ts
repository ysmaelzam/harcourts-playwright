import { defineConfig } from '@playwright/test';

const runDir = process.env.QA_RUN_DIR || '/results/manual';
export default defineConfig({
  testDir: process.env.QA_TEST_DIR || '/opt/qa/smoke',
  testMatch: '**/*.spec.{ts,js,mjs,cjs}',
  outputDir: runDir + '/artifacts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: runDir + '/playwright-report', open: 'never' }],
    ['json', { outputFile: runDir + '/results.json' }]
  ],
  use: {
    baseURL: process.env.QA_BASE_URL || 'http://host.docker.internal:4200',
    storageState: process.env.QA_AUTH_FILE || undefined,
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
});
