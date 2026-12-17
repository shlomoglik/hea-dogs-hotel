import { defineConfig } from '@playwright/test';
import { stagingProject } from '../../src/lib/firebase/target';
import { baseURL, clean } from './fixture';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.HEA_CHROMIUM },
    serviceWorkers: 'block',
    trace: 'off',
  },
  webServer: {
    command: 'next start -H 127.0.0.1 -p 3410',
    cwd: process.cwd(),
    url: baseURL,
    reuseExistingServer: false,
    env: { ...clean, HEA_RUNTIME_PROJECT: stagingProject },
  },
});
