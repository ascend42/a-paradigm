import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Coverage is measured on demand (`npm run test:coverage`); no thresholds yet.
    // Output goes to ./coverage, which the root .gitignore ignores.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'json', 'html'],
      reportsDirectory: './coverage',
      // Timing falsifiers can trip under instrumentation; still write the report.
      reportOnFailure: true,
    },
    globals: true,
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    // Brain HOME isolation: PARADIGM_BRAIN_HOME → empty temp dir per test file.
    setupFiles: ['./vitest.setup.ts'],
  },
});
