import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    setupFiles: ['web/test-setup.ts'],
    include: ['server/**/*.test.ts', 'web/**/*.test.{ts,tsx}', 'extension/**/*.test.{ts,tsx}'],
  },
});
