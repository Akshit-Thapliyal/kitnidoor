import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['{packages,tools}/*/test/**/*.test.ts', 'apps/api/test/**/*.test.ts'],
          // Starting PostgreSQL inside Node takes a few seconds on a cold machine.
          hookTimeout: 60_000,
        },
      },
      {
        extends: 'apps/web/vite.config.ts',
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.{ts,tsx}', 'apps/driver/test/**/*.test.ts'],
          environment: 'jsdom',
          setupFiles: ['apps/web/src/testing.setup.ts'],
        },
      },
    ],
  },
});
