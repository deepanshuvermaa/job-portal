import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 15000,
    hookTimeout: 60000,
    clearMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/platform/**/*.test.ts', 'src/domain/**/*.test.ts'],
          // `*.db.test.ts` next to platform code needs PostgreSQL, so it runs in the db project.
          exclude: ['**/*.db.test.ts'],
          setupFiles: ['./test/setup-env.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['test/**/*.test.ts', 'src/modules/**/*.test.ts', 'src/jobs/**/*.test.ts', 'src/**/*.db.test.ts'],
          globalSetup: ['./test/global-setup.ts'],
          setupFiles: ['./test/setup-env.ts', './test/setup-db.ts'],
        },
      },
    ],
  },
});
