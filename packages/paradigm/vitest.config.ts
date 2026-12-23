import { configDefaults, defineConfig } from 'vitest/config';

const SERIAL = ['tests/hooks-timing.test.ts', 'src/commands/history/history-from-git.test.ts'];

// Under `--coverage` the suite runs instrumented and slower. Wall-clock tests
// read PARADIGM_COVERAGE to widen their budgets (a pipe that hangs still blows
// the widened budget); an explicit PARADIGM_HOOK_BUDGET_MS still wins.
const COVERAGE_RUN = process.argv.some(a => a === '--coverage' || a.startsWith('--coverage.'));
const COVERAGE_ENV: Record<string, string> = COVERAGE_RUN
  ? { PARADIGM_COVERAGE: '1', PARADIGM_HOOK_BUDGET_MS: process.env.PARADIGM_HOOK_BUDGET_MS || '6000' }
  : {};

// Instrumented runs also get longer default test/hook timeouts (setup such as
// the warpline fixture fabric takes ~5s instrumented against a 10s hook default).
// Many tests here start a CLI or a hook as a child process. On a busy machine one
// of them passes 5 s on almost every full run, a different one each time, and
// passes alone. 20 s is the default; a test that needs more says so itself.
const COVERAGE_TIMEOUTS = COVERAGE_RUN ? { testTimeout: 20_000, hookTimeout: 30_000 } : { testTimeout: 20_000 };

const SHARED = {
  globals: true,
  env: COVERAGE_ENV,
  ...COVERAGE_TIMEOUTS,
  // Scoped learning: PARADIGM_LEARNING_HOME → empty temp dir per test file.
  setupFiles: ['./vitest.setup.ts'],
};

const INCLUDE = [
  'src/**/*.test.ts',
  'tests/**/*.test.ts',
  // Warpline viewer's pure binding/state layer (React-free, node-env safe).
  'platform-ui/src/sections/warpline/**/*.test.ts',
  // Shared docs/Academy markdown renderer (React-free).
  'platform-ui/src/sections/docs/renderMarkdown.test.ts',
  // Brain section plain-language labels (React-free).
  'platform-ui/src/sections/brain/**/*.test.ts',
  // Sentinel incident triage copy and rules (React-free).
  'platform-ui/src/sections/sentinel/**/*.test.ts',
];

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
      thresholds: { statements: 29, branches: 26, functions: 33, lines: 28 },
    },
    // Wall-clock tests (hook pipe budgets) and the real-git history falsifiers
    // run in their own group, one file at a time, AFTER the parallel group, so
    // their time budgets are not starved by the rest of the suite. Projects
    // do not use `extends` (it would concatenate include arrays).
    projects: [
      { test: { ...SHARED, name: 'unit', include: INCLUDE, exclude: [...configDefaults.exclude, ...SERIAL], sequence: { groupOrder: 0 } } },
      { test: { ...SHARED, name: 'serial', include: SERIAL, fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
});
