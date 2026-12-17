import { defineConfig } from '@playwright/test';
import { assertIsolated } from './tests/isolated';

assertIsolated();
const origin = 'http://127.0.0.1:3300';
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 60000,
  expect: { timeout: 10000 },
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: origin,
    actionTimeout: 12000,
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.HEA_CHROMIUM },
  },
  webServer: {
    command: 'next start -H 127.0.0.1 -p 3300',
    url: origin,
    reuseExistingServer: false,
    timeout: 60000,
  },
});
