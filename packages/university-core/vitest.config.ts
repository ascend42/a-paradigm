import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
    // The core writes through an injected writer; its own tests inject a plain one.
    setupFiles: ['src/__tests__/test-writer.ts'],
  },
});
