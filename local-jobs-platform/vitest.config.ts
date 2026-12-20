import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    // App-wide setup (language, cleanup), then the auth suite's setup (clears storage between tests).
    setupFiles: ['./src/test/setup.ts', './src/features/auth/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts'],
    css: false,
    restoreMocks: true,
    env: {
      VITE_API_URL: 'http://api.test.invalid',
    },
  },
});
