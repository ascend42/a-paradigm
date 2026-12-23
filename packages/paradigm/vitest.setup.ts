/**
 * Test isolation for the CLI suite, per test file, before the test file and
 * anything it imports are loaded.
 *
 * Home: HOME (and USERPROFILE, which os.homedir() reads on Windows) point at an
 * EMPTY temp dir, so both per-call lookups (os.homedir()) and module constants
 * captured at import resolve inside the sandbox. No test can read or write the
 * real ~/.paradigm (agents, notebooks, sessions, score) or ~/.claude. A test
 * that needs its own home still sets HOME itself and restores what it found,
 * which is this sandbox. The real home stays available as
 * PARADIGM_TEST_REAL_HOME for a child process that needs it (none does today).
 * Same contract as packages/paradigm-mcp/vitest.setup.ts.
 *
 * Scoped learning: per-repo user and machine learning stores resolve under
 * PARADIGM_LEARNING_HOME (an empty temp dir per test file), so no test writes
 * into the real ~/.paradigm/projects.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll } from 'vitest';

const realHome = os.homedir();
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-test-home-'));
process.env.PARADIGM_TEST_REAL_HOME ??= realHome;
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

// The brain home is its own variable: keep it out of the real ~/.paradigm/brains too.
const brainHome = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-brain-home-'));
process.env.PARADIGM_BRAIN_HOME = brainHome;

const learningHome = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-learning-home-'));
process.env.PARADIGM_LEARNING_HOME = learningHome;
// Temp roots are not git repositories; keep their repo home (review F4 rule).
// The scoped-learning tests unset this to exercise the no-repo-home path.
process.env.PARADIGM_LEARNING_ASSUME_REPO = '1';

afterAll(() => {
  for (const dir of [sandboxHome, brainHome, learningHome]) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
