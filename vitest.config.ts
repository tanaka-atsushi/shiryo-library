import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    setupFiles: ['extension/test-setup.ts'],
    include: ['extension/**/*.test.{ts,tsx}'],
  },
});
