import { defineConfig } from '@playwright/test';

/** Drives the installed app on an Android emulator. GitHub Actions runs it, see android.yml. */
export default defineConfig({
  testDir: 'e2e/android',
  timeout: 8 * 60_000,
  reporter: 'list',
  webServer: {
    command: 'npm start -- -- --port 3000',
    url: 'http://localhost:3000/health',
    env: { DATABASE_URL: 'pglite:memory', LOG_LEVEL: 'error' },
    timeout: 60_000,
  },
});
