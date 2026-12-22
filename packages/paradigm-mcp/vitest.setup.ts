/**
 * Test isolation. Home: see the HOME block below. Brain: every test file starts with
 * PARADIGM_BRAIN_HOME pointing at an EMPTY temp dir, so no test (including the
 * tools-list budget test) can ever see the real ~/.paradigm/brains.
 * Tests that need a brain use makeSandbox(), which overrides it per sandbox.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll } from 'vitest';

// Home isolation: every test file starts with HOME (and USERPROFILE, which
// os.homedir() reads on Windows) pointing at an EMPTY temp dir. This file runs
// before the test file and anything it imports, so both per-call lookups
// (os.homedir()) and module constants captured at import (GLOBAL_AGENTS_DIR in
// agent-loader and agent-state, the symphony score dir, ...) resolve inside the
// sandbox. No test can read or write the real ~/.paradigm: notebooks, agents,
// sessions, score. A test that needs its own home still sets HOME itself.
// The real home stays available as PARADIGM_TEST_REAL_HOME for a child process
// that needs it (none does today).
const realHome = os.homedir();
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-test-home-'));
process.env.PARADIGM_TEST_REAL_HOME ??= realHome;
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-brain-home-'));
process.env.PARADIGM_BRAIN_HOME = isolated;

// Scoped learning: per-repo user and machine stores (verdicts, nominations,
// promotion-decisions, ...) resolve under PARADIGM_LEARNING_HOME, so no test
// writes into the real ~/.paradigm/projects.
const learningHome = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-learning-home-'));
process.env.PARADIGM_LEARNING_HOME = learningHome;
// Temp roots are not git repositories; keep their repo home (review F4 rule).
// The scoped-learning tests unset this to exercise the no-repo-home path.
process.env.PARADIGM_LEARNING_ASSUME_REPO = '1';

afterAll(() => {
  fs.rmSync(sandboxHome, { recursive: true, force: true });
  fs.rmSync(isolated, { recursive: true, force: true });
  fs.rmSync(learningHome, { recursive: true, force: true });
});
