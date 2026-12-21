import { defineConfig } from 'vitest/config';

// Under `--coverage` the suite runs instrumented and slower; wall-clock tests
// (brain-hardening's ReDoS falsifiers) read PARADIGM_COVERAGE to widen budgets.
const COVERAGE_RUN = process.argv.some(a => a === '--coverage' || a.startsWith('--coverage.'));

export default defineConfig({
  test: {
    // `npm run test:coverage` (CI runs it) fails below these floors. They sit a
    // little under the measured numbers; raise them as coverage grows.
    // Output goes to ./coverage, which the root .gitignore ignores.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'json', 'html'],
      reportsDirectory: './coverage',
      // Timing falsifiers can trip under instrumentation; still write the report.
      reportOnFailure: true,
      thresholds: { statements: 53, branches: 45, functions: 56, lines: 54 },
    },
    env: COVERAGE_RUN ? { PARADIGM_COVERAGE: '1' } : {},
    // Instrumented runs get longer default test/hook timeouts.
    ...(COVERAGE_RUN ? { testTimeout: 15_000, hookTimeout: 30_000 } : {}),
    globals: true,
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    // Per test file, before any import: HOME/USERPROFILE, PARADIGM_BRAIN_HOME and
    // PARADIGM_LEARNING_HOME → empty temp dirs. No test reaches the real ~/.paradigm.
    setupFiles: ['./vitest.setup.ts'],
  },
});
