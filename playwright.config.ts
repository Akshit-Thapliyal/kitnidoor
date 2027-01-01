import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

/** Runs the built app against an empty database in memory, in the same way as the live site. */
export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'android/**',
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // CI downloads its own browser. Elsewhere, the installed Chrome saves that download.
    ...(!process.env.CI && { channel: 'chrome' }),
    // Machines without a graphics card draw the 3D map with the processor. Chrome wants to be asked.
    launchOptions: { args: process.env.CI ? ['--enable-unsafe-swiftshader'] : [] },
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'computer', use: { ...devices['Desktop Chrome'] } },
  ],
  // Almost every page draws the city in 3D, and all browsers share one graphics card. GitHub's
  // machines have none: there a picture takes a second, so the same checks get more time.
  workers: process.env.CI ? 1 : 3,
  timeout: process.env.CI ? 240_000 : 60_000,
  expect: { timeout: process.env.CI ? 60_000 : 15_000 },
  webServer: {
    command: `npm run build && npm start -- -- --port ${PORT}`,
    url: `http://localhost:${PORT}/health`,
    env: { DATABASE_URL: 'pglite:memory', LOG_LEVEL: 'error' },
    timeout: 60_000,
  },
});
