import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  use: {
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined },
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    viewport: { width: 1360, height: 860 },
  },
  reporter: 'list',
});
