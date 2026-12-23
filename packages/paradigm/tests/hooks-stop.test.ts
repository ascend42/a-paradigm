/**
 * v6.0.4 Wave 5 — Stop hook regression tests (cases A-G).
 *
 * Spawns `bash` against `paradigm-common.sh` with seeded fixture project
 * directories. Verifies the agent-owned-enforcement gating: aspect drift +
 * aspect coverage advisories emit only when the `compliance` archetype is
 * on the roster, while syntax checks (Check 4 broken anchor), missing-
 * .purpose checks (Check 1/2), and lore-required (Check 7) stay
 * unconditional.
 *
 * Critical fixture concern: `paradigm-common.sh` invokes
 * `paradigm compliance-check --json --auto-heal --learn --trigger on-stop`
 * (lines 541-550). The v5.37.12 fail-closed fix BLOCKS on non-zero exit.
 * To isolate tests from the developer's globally-linked CLI we stub a
 * fake `paradigm` binary in a per-test PATH dir that emits the JSON the
 * hook expects (driftedCount/healedCount/usedButUndeclaredCount).
 *
 * Cohort coverage:
 *   A: rostered + drift              → blocks
 *   B: rostered + clean              → exits 0
 *   C: rostered + broken anchor      → blocks (Check 4)
 *   D: NOT rostered + broken anchor  → blocks (Check 4 unconditional)
 *   E: NOT rostered + drift          → exits 0; snapshot still recorded
 *   F: NOT rostered + missing .purpose → blocks (Check 1/2 unconditional)
 *   G: any roster + 3+ source files no lore → blocks (Check 7 unconditional)
 */

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync, type SpawnSyncReturns } from 'child_process';
import { learnPathStubLines, childHome, childSessionFile, childState, recordStateDir } from '../src/test-shell-utils.js';
import { SHELL_TEST_TIMEOUT } from '../src/test-shell-utils.js';

// Every test here starts several processes (shells, git, node). Under the whole suite's load single tests,
// a different one each run, passed the 5 s default while passing alone: the file takes the limit the other
// multi-process hook tests have.
vi.setConfig({ testTimeout: SHELL_TEST_TIMEOUT });

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

const COMMON_SH = path.resolve(
  __dirname,
  '..',
  'src',
  'commands',
  'hooks',
  'scripts',
  'paradigm-common.sh',
);

interface FixtureOptions {
  /** Whether to roster the `compliance` archetype (cohort flip). */
  rosterCompliance: boolean;
  /** Optional `.purpose` files to seed. Map of relative path → contents. */
  purposes?: Record<string, string>;
  /** Optional source files to seed. Map of relative path → contents. */
  sources?: Record<string, string>;
  /** Stub `paradigm compliance-check --json` JSON payload. */
  complianceJson?: string;
  /** Exit status of the stubbed `paradigm compliance-check` (default 0). The real command exits 1 when it found a violation. */
  complianceExit?: number;
  /** Content of `.paradigm/.habits-blocking`, which the real compliance-check writes when a block habit was missed. */
  habitsBlocking?: string;
  /** When true, omit the paradigm stub (simulates missing binary, exit 127). */
  noParadigmStub?: boolean;
  /**
   * Newline-separated git diff output to feed `MODIFIED`. The fixture also
   * physically creates each path under sources/purposes when listed.
   */
  modified: string[];
  /** Pre-seed `.paradigm/lore/entries/<today>/` with a stub entry. */
  withTodayLore?: boolean;
  /**
   * v6.1: stub response for `paradigm internal active-remediations --json`
   * (consumed by Check 14). Default `'[]'` (no active remediations). The
   * shape MUST match `RemediationOutput[]` — bash uses literal grep on
   * `"id":"…"`, `"severity":"…"`, `"claimant":"…"`, `"reason":"…"` keys.
   */
  remediationsJson?: string;
  /** v6.1: PARADIGM_OVERRIDE comma-separated id list (Check 14 env-var path). */
  paradigmOverride?: string;
  /**
   * v6.1: seed remediation YAML files under `.paradigm/remediations/`.
   * Map of `<id>` → YAML body. Used by Case J (presence-vs-absence) and as
   * realistic on-disk audit trail; the bash script never reads these
   * directly (it goes through the helper) but the directory existence
   * check + override-event writer need real fs state.
   */
  remediationYamls?: Record<string, string>;
  /**
   * Stub answer for `paradigm purpose coverage <dirs...>` (tab-separated
   * "<dir>\t(covered|uncovered)\t<file|->" lines). Undefined = the stub prints
   * nothing, like a CLI without the command, so the hook falls back.
   */
  coverageTsv?: string;
  /** Run with PARADIGM_AUTO_FIX=1. */
  autoFix?: boolean;
}

interface FixtureResult {
  rootDir: string;
  binDir: string;
  cleanup: () => void;
  run: () => SpawnSyncReturns<string>;
}

function seedFixture(opts: FixtureOptions): FixtureResult {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-hooks-'));
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-bin-'));

  // .paradigm/ scaffold
  fs.mkdirSync(path.join(rootDir, '.paradigm', 'events'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.paradigm', 'lore', 'entries'), {
    recursive: true,
  });

  // roster.yaml — cohort flip
  const active = opts.rosterCompliance
    ? ['architect', 'builder', 'compliance']
    : ['architect', 'builder'];
  fs.writeFileSync(
    path.join(rootDir, '.paradigm', 'roster.yaml'),
    `version: '1.0'\nactive:\n${active.map((a) => `  - ${a}`).join('\n')}\n`,
    'utf8',
  );

  // .purpose files
  if (opts.purposes) {
    for (const [rel, content] of Object.entries(opts.purposes)) {
      const full = path.join(rootDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }
  }

  // source files
  if (opts.sources) {
    for (const [rel, content] of Object.entries(opts.sources)) {
      const full = path.join(rootDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }
  }

  // today-lore stub
  if (opts.withTodayLore) {
    const today = new Date().toISOString().slice(0, 10);
    const dir = path.join(rootDir, '.paradigm', 'lore', 'entries', today);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'L-stub.yaml'),
      'id: L-stub\ntitle: stub\n',
      'utf8',
    );
  }

  if (opts.habitsBlocking) fs.writeFileSync(path.join(rootDir, '.paradigm', '.habits-blocking'), opts.habitsBlocking, 'utf8');

  // v6.1: seed remediation YAMLs (Wave 5 cases B/C/D/H/J). Note the helper
  // (`paradigm internal active-remediations --json`) is *stubbed* below —
  // the on-disk YAMLs are written for realism + Case J (dir presence) but
  // bash goes through the helper, never reads the YAMLs directly.
  if (opts.remediationYamls) {
    const rmdDir = path.join(rootDir, '.paradigm', 'remediations');
    fs.mkdirSync(rmdDir, { recursive: true });
    for (const [id, body] of Object.entries(opts.remediationYamls)) {
      fs.writeFileSync(path.join(rmdDir, `${id}.yaml`), body, 'utf8');
    }
  }

  // Stub `paradigm` binary in binDir. The script invokes it with various
  // arguments; we care about `compliance-check --json` and (v6.1) the
  // hidden `internal active-remediations --json`. Default is a clean
  // response (drift=0, no active remediations). Any other invocation
  // (e.g., `enforcement resolve --json` for ENFORCEMENT_MAP) returns
  // an empty string + exit 0.
  if (!opts.noParadigmStub) {
    const json = opts.complianceJson ?? '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}';
    const remediationsJson = opts.remediationsJson ?? '[]';
    const stubPath = path.join(binDir, 'paradigm');
    fs.writeFileSync(
      stubPath,
      `#!/bin/sh
${learnPathStubLines(path.join(binDir, 'machine', 'stub', 'events'))}case "$1" in
  compliance-check)
    cat <<'JSON'
${json}
JSON
    exit ${opts.complianceExit ?? 0}
    ;;
  enforcement)
    # Empty enforcement map → all checks fall back to defaults
    exit 0
    ;;
  purpose)
    if [ "$2" = "coverage" ] && [ -f "${binDir}/coverage.tsv" ]; then
      cat "${binDir}/coverage.tsv"
    fi
    exit 0
    ;;
  internal)
    if [ "$2" = "active-remediations" ]; then
      cat <<'JSON'
${remediationsJson}
JSON
      exit 0
    fi
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
`,
      'utf8',
    );
    fs.chmodSync(stubPath, 0o755);
    if (opts.coverageTsv !== undefined) {
      fs.writeFileSync(path.join(binDir, 'coverage.tsv'), opts.coverageTsv, 'utf8');
    }
  }

  return {
    rootDir,
    binDir,
    cleanup: () => {
      fs.rmSync(rootDir, { recursive: true, force: true });
      fs.rmSync(binDir, { recursive: true, force: true });
    },
    run: () => {
      // Source paradigm-common.sh from inside the fixture root, with the
      // stub binDir prepended to PATH so the shell finds our fake paradigm.
      const env: Record<string, string> = {
        PATH: opts.noParadigmStub ? '/usr/bin:/bin' : `${binDir}:/usr/bin:/bin`,
        HOME: childHome(rootDir),
        PARADIGM_LEARNING_HOME: binDir,
        CWD: rootDir,
        MODIFIED: opts.modified.join('\n'),
        ...(opts.autoFix ? { PARADIGM_AUTO_FIX: '1' } : {}),
      };
      // Use a single bash invocation that cd's into the fixture, sources
      // the script, then prints a structured tail we parse for assertions.
      const script = `
set +e
cd "${rootDir}"
. "${COMMON_SH}"
echo "===VIOLATION_COUNT==="
echo "$VIOLATION_COUNT"
echo "===VIOLATIONS==="
echo "$VIOLATIONS"
echo "===ADVISORY==="
echo "$ADVISORY"
echo "===HAS_COMPLIANCE_CLAIMANT==="
echo "$HAS_COMPLIANCE_CLAIMANT"
`;
      return spawnSync('bash', ['-c', script], {
        env,
        encoding: 'utf8',
      });
    },
  };
}

interface ParsedHookOutput {
  violationCount: number;
  violations: string;
  advisory: string;
  hasComplianceClaimant: string;
  raw: string;
}

function parseHookOutput(stdout: string): ParsedHookOutput {
  const sections = stdout.split(/===([A-Z_]+)===\n/);
  const out: Record<string, string> = {};
  for (let i = 1; i < sections.length; i += 2) {
    out[sections[i]] = (sections[i + 1] ?? '').trimEnd();
  }
  return {
    violationCount: Number(out.VIOLATION_COUNT?.trim() ?? '0') || 0,
    violations: out.VIOLATIONS ?? '',
    advisory: out.ADVISORY ?? '',
    hasComplianceClaimant: out.HAS_COMPLIANCE_CLAIMANT?.trim() ?? '',
    raw: stdout,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let cleanups: Array<() => void> = [];

afterEach(() => {
  cleanups.forEach((fn) => fn());
  cleanups = [];
});

describe('paradigm-common.sh — cohort gating (v6.0.4)', () => {
  // -------------------------------------------------------------------------
  // Case A: compliance rostered + drift simulated → still blocks.
  // -------------------------------------------------------------------------
  it('A: compliance rostered + drift → emits "aspect anchor(s) have drifted" violation', () => {
    const fx = seedFixture({
      rosterCompliance: true,
      complianceJson:
        '{"driftedCount":2,"healedCount":0,"usedButUndeclaredCount":0}',
      purposes: {
        '.purpose':
          'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\naspects:\n  ~something:\n    description: x\n',
      },
      sources: {
        // Empty modified list; drift signal comes from the stubbed paradigm JSON.
      },
      modified: [],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    expect(result.status).toBe(0);
    const parsed = parseHookOutput(result.stdout);
    expect(parsed.hasComplianceClaimant).toBe('true');
    expect(parsed.violations).toContain('aspect anchor(s) have drifted');
    expect(parsed.violationCount).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // Case B: compliance rostered + clean repo → no violations.
  // -------------------------------------------------------------------------
  it('B: compliance rostered + clean repo → zero violations', () => {
    const fx = seedFixture({
      rosterCompliance: true,
      complianceJson:
        '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}',
      purposes: {
        '.purpose': 'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\n',
      },
      modified: [],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);
    expect(parsed.hasComplianceClaimant).toBe('true');
    expect(parsed.violationCount).toBe(0);
    expect(parsed.violations).not.toContain('aspect anchor(s) have drifted');
  });

  // -------------------------------------------------------------------------
  // Case C: compliance rostered + Check 4 broken anchor → blocks.
  // -------------------------------------------------------------------------
  it('C: compliance rostered + broken anchor → Check 4 still blocks', () => {
    const fx = seedFixture({
      rosterCompliance: true,
      complianceJson:
        '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}',
      purposes: {
        '.purpose':
          'version: 2.0.0\nanchors:\n  - missing/file.ts: nonexistent\n',
      },
      modified: [],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);
    expect(parsed.hasComplianceClaimant).toBe('true');
    expect(parsed.violations).toContain('Aspect anchor');
    expect(parsed.violations).toContain('does not exist');
    expect(parsed.violationCount).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // Case D: compliance NOT rostered + Check 4 broken anchor → still blocks.
  // -------------------------------------------------------------------------
  it('D: NOT rostered + broken anchor → Check 4 still blocks (syntax stays unconditional)', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      complianceJson:
        '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}',
      purposes: {
        '.purpose':
          'version: 2.0.0\nanchors:\n  - missing/file.ts: nonexistent\n',
      },
      modified: [],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);
    expect(parsed.hasComplianceClaimant).toBe('false');
    expect(parsed.violations).toContain('Aspect anchor');
    expect(parsed.violations).toContain('does not exist');
    expect(parsed.violationCount).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // Case E: compliance NOT rostered + drift → exits 0; snapshot still written.
  // -------------------------------------------------------------------------
  it('E: NOT rostered + drift → no drift violation; compliance-history.jsonl still snapshots', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      complianceJson:
        '{"driftedCount":3,"healedCount":0,"usedButUndeclaredCount":0}',
      purposes: {
        '.purpose':
          'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\naspects:\n  ~something:\n    description: x\n',
      },
      modified: [],
    });
    cleanups.push(fx.cleanup);

    // Scoped learning S2: the machine home (the stub's learn-path answer).
    const historyPath = path.join(fx.binDir, 'machine', 'stub', 'events', 'compliance-history.jsonl');
    const before = fs.existsSync(historyPath)
      ? fs.readFileSync(historyPath, 'utf8').split('\n').filter(Boolean).length
      : 0;

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);

    expect(parsed.hasComplianceClaimant).toBe('false');
    // Drift detected upstream (compute is unconditional) but emission is gated.
    expect(parsed.violations).not.toContain('aspect anchor(s) have drifted');

    // Loid data continuity — snapshot row added.
    expect(fs.existsSync(historyPath)).toBe(true);
    const after = fs
      .readFileSync(historyPath, 'utf8')
      .split('\n')
      .filter(Boolean).length;
    expect(after).toBe(before + 1);
    const lastLine = fs
      .readFileSync(historyPath, 'utf8')
      .trimEnd()
      .split('\n')
      .pop()!;
    expect(lastLine).toMatch(/"timestamp":"/);
    expect(lastLine).toMatch(/"violations":/);
  });

  // -------------------------------------------------------------------------
  // Case F: compliance NOT rostered + missing .purpose for modified source
  //         → Check 1/2 still block (general framework hygiene).
  // -------------------------------------------------------------------------
  it('F: NOT rostered + modified source without covering .purpose → still blocks', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      complianceJson:
        '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}',
      // No .purpose anywhere
      sources: {
        'src/foo.ts': 'export const foo = 1;\n',
        'src/bar.ts': 'export const bar = 2;\n',
      },
      modified: ['src/foo.ts', 'src/bar.ts'],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);
    expect(parsed.hasComplianceClaimant).toBe('false');
    // Check 1/2 emit messages mentioning missing .purpose / covering files.
    expect(parsed.violationCount).toBeGreaterThanOrEqual(1);
    expect(parsed.violations.toLowerCase()).toMatch(/\.purpose/);
  });

  // -------------------------------------------------------------------------
  // Shared coverage rule (#purpose-coverage, T-2026-10-27-003): Checks 1/2 ask
  // `paradigm purpose coverage`; an ancestor counts only if it documents the
  // dir, placeholders never count.
  // -------------------------------------------------------------------------
  const PKG_PURPOSE = 'description: The pkg package.\ncomponents:\n  pkg-cli:\n    description: CLI in src/cli/a.ts.\n';

  it('shared rule: an undocumented dir under an ancestor .purpose is a Check 2 gap', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: { 'pkg/.purpose': PKG_PURPOSE },
      sources: { 'pkg/src/cli/a.ts': 'export {};\n', 'pkg/scripts/b.ts': 'export {};\n' },
      modified: ['pkg/src/cli/a.ts', 'pkg/scripts/b.ts'],
      coverageTsv: 'pkg/src/cli\tcovered\tpkg/.purpose\npkg/scripts\tuncovered\t-\n',
    });
    cleanups.push(fx.cleanup);
    const parsed = parseHookOutput(fx.run().stdout);
    const [check1, check2] = parsed.violations.split('no .purpose documents them');
    expect(check2).toBeDefined();
    expect(check2).toContain('pkg/scripts');
    expect(check2).not.toContain('pkg/src/cli');
    // pkg/src/cli is covered by pkg/.purpose, which was not updated → Check 1.
    expect(check1).toContain('pkg/src/cli');
    expect(check1).not.toContain('pkg/scripts');
  });

  it('shared rule: a dir covered via its ancestor is clean once that ancestor is updated', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: { 'pkg/.purpose': PKG_PURPOSE },
      sources: { 'pkg/src/cli/a.ts': 'export {};\n' },
      modified: ['pkg/src/cli/a.ts', 'pkg/.purpose'],
      coverageTsv: 'pkg/src/cli\tcovered\tpkg/.purpose\n',
    });
    cleanups.push(fx.cleanup);
    const parsed = parseHookOutput(fx.run().stdout);
    expect(parsed.violations).not.toContain('pkg/src/cli');
  });

  it('shared rule: a placeholder own .purpose (reported uncovered) is a Check 2 gap', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: {
        'core/.purpose': '# Auto-generated .purpose stub — update with real descriptions\ncomponents:\n  core:\n    description: "TODO: describe this component"\n',
      },
      sources: { 'core/x.ts': 'export {};\n' },
      modified: ['core/x.ts'],
      coverageTsv: 'core\tuncovered\t-\n',
    });
    cleanups.push(fx.cleanup);
    const parsed = parseHookOutput(fx.run().stdout);
    expect(parsed.violations).toContain('no .purpose documents them');
    expect(parsed.violations).toContain('core');
  });

  it('PARADIGM_AUTO_FIX=1 queues the gap as a task, writes no stub, and still names the dir', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      sources: { 'lib/x.ts': 'export {};\n' },
      modified: ['lib/x.ts'],
      coverageTsv: 'lib\tuncovered\t-\n#queued\tT-2026-10-27-009\n',
      autoFix: true,
    });
    cleanups.push(fx.cleanup);
    const parsed = parseHookOutput(fx.run().stdout);
    expect(fs.existsSync(path.join(fx.rootDir, 'lib', '.purpose'))).toBe(false);
    expect(parsed.violations).toContain('no .purpose documents them');
    expect(parsed.violations).toContain('lib');
    expect(parsed.violations).toContain('Queued for the Documentor as task T-2026-10-27-009');
    expect(parsed.raw).not.toContain('Created stub .purpose');
  });

  it("Cid's JSON queue lines in .pending-review never mark a .purpose stale", () => {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: { '.purpose': 'description: The whole project, documented at the root level.\n' },
      modified: [],
    });
    cleanups.push(fx.cleanup);
    fs.writeFileSync(
      path.join(fx.rootDir, '.paradigm', '.pending-review'),
      JSON.stringify({ path: 'pkg/scripts', reason: 'captain-debrief-new-symbols', context: 'New symbols: #x' }) + '\n',
    );
    const parsed = parseHookOutput(fx.run().stdout);
    expect(parsed.violations).not.toContain('./.purpose');
    expect(parsed.violations + parsed.advisory).not.toContain("were NOT updated");
  });

  it('shared rule: a CLI without `purpose coverage` falls back to the nearest-.purpose walk', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: { 'pkg/.purpose': PKG_PURPOSE },
      sources: { 'pkg/scripts/b.ts': 'export {};\n' },
      modified: ['pkg/scripts/b.ts'],
    });
    cleanups.push(fx.cleanup);
    const parsed = parseHookOutput(fx.run().stdout);
    // Fallback: pkg/.purpose is the nearest file → Check 1, not Check 2.
    expect(parsed.violations).not.toContain('no .purpose documents them');
    expect(parsed.violations).toContain('pkg/scripts');
  });

  // -------------------------------------------------------------------------
  // Case G: any roster + 3+ source files modified without lore → blocks (Check 7).
  // (Spec said 4+; actual threshold is 3 — see paradigm-common.sh:458.)
  // -------------------------------------------------------------------------
  it('G: 3+ source files modified without lore entry → Check 7 blocks (any roster)', () => {
    const fx = seedFixture({
      rosterCompliance: true,
      complianceJson:
        '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}',
      // Provide a covering .purpose so Check 1/2 don't also fire (we want to
      // isolate the lore-required violation here).
      purposes: {
        'src/.purpose':
          'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\n',
      },
      sources: {
        'src/a.ts': 'export const a = 1;\n',
        'src/b.ts': 'export const b = 2;\n',
        'src/c.ts': 'export const c = 3;\n',
        'src/.purpose':
          'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\n',
      },
      // Include the .purpose update too so Check 1/2 are satisfied.
      modified: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/.purpose'],
    });
    cleanups.push(fx.cleanup);

    const result = fx.run();
    const parsed = parseHookOutput(result.stdout);
    // Lore-required (Check 7) message contains "no lore entry".
    expect(parsed.violations).toContain('no lore entry');
    expect(parsed.violationCount).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// 9.0 slice 1.6 (spec H2 row 1; inventory G5 and contradiction 19).
// Check 1 requires the .purpose that covers the changed source. It used to
// pass when ANY Paradigm file was in the judged set.
// ---------------------------------------------------------------------------
// 9.0 phase 1 closing measurement, finding G: with a habit set to block, the
// Stop output named the habit AND said "paradigm compliance-check failed to
// run (exit 1)". The command had run: exit 1 is how it says it found something.
describe('a non-zero exit that carries a result is not a failure to run', () => {
  const base = {
    rosterCompliance: false,
    purposes: { 'src/.purpose': 'version: 2.0.0\ncomponents:\n  a:\n    description: A.\n    path: a.ts\n' },
    sources: { 'src/a.ts': 'export const a = 1;\n' },
    modified: ['src/a.ts', 'src/.purpose'],
  };
  // what the real command printed in the measurement (compliance-habit-block.txt), exit 1
  const BLOCKED = JSON.stringify({
    violations: ['Blocking habit not satisfied: Record Lore for Significant Changes — 3 source files modified, no lore entry'],
    habits: { evaluation: { total: 3, followed: 0, skipped: 3, partial: 0, unknown: 0, blockingViolations: 1, blocksCompletion: true } },
    driftedCount: 0, healedCount: 0, usedButUndeclaredCount: 0,
  });

  it('a habit that blocks: the habit is the one finding', () => {
    const fx = seedFixture({ ...base, complianceJson: BLOCKED, complianceExit: 1, habitsBlocking: 'Record Lore for Significant Changes: 3 source files modified, no lore entry' });
    cleanups.push(fx.cleanup);
    const out = parseHookOutput(fx.run().stdout);
    expect(out.violations).toContain('Blocking habit(s) not satisfied:');
    expect(out.violations).toContain('Record Lore for Significant Changes: 3 source files modified, no lore entry');
    expect(out.violations + out.advisory).not.toContain('failed to run');
    expect(out.violationCount).toBe(1);
  });

  it('a non-zero exit with no result is still a failure to run, and blocks', () => {
    for (const json of ['', 'TypeError: cannot read properties of undefined']) {
      const fx = seedFixture({ ...base, complianceJson: json, complianceExit: 1 });
      cleanups.push(fx.cleanup);
      const out = parseHookOutput(fx.run().stdout);
      expect(out.violations).toContain('paradigm compliance-check failed to run (exit 1).');
    }
  });
});

describe('Check 1 requires the covering .purpose', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => { while (cleanups.length) cleanups.pop()!(); });
  const PKG = 'description: The pkg package.\ncomponents:\n  pkg-cli:\n    description: CLI in src/cli/a.ts.\n';
  const OK_JSON = '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}';

  it('another Paradigm file in the change set does not satisfy it (lore, portal.yaml, a different .purpose)', () => {
    for (const other of ['.paradigm/lore/entries/2026-12-23/L-1.yaml', 'portal.yaml', 'other/.purpose']) {
      const fx = seedFixture({
        rosterCompliance: false,
        complianceJson: OK_JSON,
        purposes: { 'pkg/.purpose': PKG, 'other/.purpose': PKG },
        sources: { 'pkg/src/cli/a.ts': 'export {};\n', [other]: 'x: 1\n' },
        modified: ['pkg/src/cli/a.ts', other],
        coverageTsv: 'pkg/src/cli\tcovered\tpkg/.purpose\n',
      });
      cleanups.push(fx.cleanup);
      const parsed = parseHookOutput(fx.run().stdout);
      expect(parsed.violations, other).toContain('without updating the .purpose that covers them');
      expect(parsed.violations, other).toContain('pkg/src/cli -> pkg/.purpose');
    }
  });

  it('names each directory once with the file to update, and counts directories', () => {
    const fx = seedFixture({
      rosterCompliance: false,
      complianceJson: OK_JSON,
      purposes: { 'pkg/.purpose': PKG, 'lib/.purpose': PKG },
      sources: { 'pkg/src/a.ts': 'export {};\n', 'pkg/src/b.ts': 'export {};\n', 'pkg/src/sub/c.ts': 'export {};\n', 'lib/d.ts': 'export {};\n' },
      modified: ['pkg/src/a.ts', 'pkg/src/b.ts', 'pkg/src/sub/c.ts', 'lib/d.ts', 'lib/.purpose'],
      coverageTsv: 'pkg/src\tcovered\tpkg/.purpose\npkg/src/sub\tcovered\tpkg/.purpose\nlib\tcovered\tlib/.purpose\n',
    });
    cleanups.push(fx.cleanup);
    const v = parseHookOutput(fx.run().stdout).violations;
    expect(v).toContain('in 2 director(ies)');
    expect(v.split('pkg/src -> pkg/.purpose')).toHaveLength(2);
    expect(v).toContain('pkg/src/sub -> pkg/.purpose');
    expect(v).not.toContain('lib ->'); // its covering .purpose was updated
  });
});

// The whole Claude Code Stop hook in a real repository, with a session ledger.
// PARADIGM_HOOK_SCRIPTS_DIR runs the same scenarios against another copy of
// the scripts: that is how item 19 was settled against the 8.5 scripts.
describe('Stop hook: a .purpose written outside the Write/Edit ledger clears the block (inventory item 19)', () => {
  const SCRIPTS_DIR = process.env.PARADIGM_HOOK_SCRIPTS_DIR || path.dirname(COMMON_SH);
  const SHELL = process.platform === 'win32' ? process.env.PARADIGM_TEST_BASH || 'C:\\Program Files\\Git\\bin\\bash.exe' : 'sh';
  const posix = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p);
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  const git = (cwd: string, ...args: string[]) =>
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

  function repo(): { root: string; bin: string } {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-item19-')));
    const bin = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-item19-bin-')));
    dirs.push(root, bin);
    fs.writeFileSync(
      path.join(bin, 'paradigm'),
      // `internal state-dir`: where the judging state of the session lives (#session-state). The Stop hook keeps
      // the last blocked violation set there, never in the workspace, so "one block per set" needs the answer.
      `#!/bin/sh
if [ "$1" = internal ] && [ "$2" = state-dir ]; then
  printf '%s/sessions\\n' '${path.join(bin, 'state').replace(/\\/g, '/')}'
  exit 0
fi
case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`,
    );
    fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
    fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "1.0"\n');
    fs.writeFileSync(path.join(root, '.paradigm', '.gitignore'), '/.sessions/\n/events/\n');
    fs.mkdirSync(path.join(root, 'src', 'cart'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 1;\n');
    fs.writeFileSync(path.join(root, 'src', '.purpose'), 'version: 2.0.0\ncomponents:\n  cart:\n    description: Cart totals.\n    path: cart/cart.ts\n');
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'init');
    return { root, bin };
  }

  /** A session that started ten minutes ago and edited `files` through Write/Edit. */
  function session(root: string, sid: string, files: string[]): void {
    // the ledger and the start marker are in the session's machine-home folder (#session-state), where the hook keeps them
    childHome(root);
    fs.writeFileSync(childSessionFile(root, `${sid}.touched`), files.map((f) => `${f}\n`).join(''));
    fs.writeFileSync(childSessionFile(root, `${sid}.started`), '');
    const at = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(childSessionFile(root, `${sid}.started`), at, at);
  }

  function stop(root: string, bin: string, sid: string) {
    const systemPath = (process.env.PATH || '').split(path.delimiter);
    return spawnSync(SHELL, [posix(path.join(SCRIPTS_DIR, 'claude-code-stop.sh'))], {
      input: JSON.stringify({ cwd: root, hook_event_name: 'Stop', session_id: sid, stop_hook_active: false }),
      cwd: root,
      env: { ...process.env, PATH: [bin, ...systemPath].join(path.delimiter), HOME: childHome(root), CLAUDE_PROJECT_DIR: '' } as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
  }

  /** Write src/.purpose through the MCP tool the block message recommends. No hook sees this write. */
  async function mcpAddComponent(root: string, args: Record<string, unknown>): Promise<void> {
    const { handlePurposePortalTool } = await import('../../paradigm-mcp/src/tools/purpose-portal.js');
    const { loadProjectContext } = await import('../../paradigm-mcp/src/utils/index-loader.js');
    const ctx = await loadProjectContext(root);
    const before = fs.readFileSync(path.join(root, 'src', '.purpose'), 'utf8');
    const res = await handlePurposePortalTool('paradigm_purpose_add_component', { purposeFile: 'src/.purpose', ...args }, ctx, async () => {});
    expect(res?.text, 'the MCP tool answered').toBeTruthy();
    expect(fs.readFileSync(path.join(root, 'src', '.purpose'), 'utf8'), 'the MCP tool wrote the file').not.toBe(before);
  }

  it('source edited through Write/Edit, .purpose untouched: blocks and names the file', () => {
    const { root, bin } = repo();
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
    session(root, 's1', ['src/cart/cart.ts']);
    const r = stop(root, bin, 's1');
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain('src/cart -> src/.purpose');
  });

  it('the covering .purpose written through the MCP tool (not in the ledger) clears the block', async () => {
    const { root, bin } = repo();
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
    session(root, 's2', ['src/cart/cart.ts']);
    expect(stop(root, bin, 's2').status).toBe(2);

    await mcpAddComponent(root, { id: 'cart', description: 'Cart totals, doubled.' });
    expect(fs.readFileSync(childSessionFile(root, 's2.touched'), 'utf8')).toBe('src/cart/cart.ts\n'); // still not in the ledger

    const r = stop(root, bin, 's2');
    expect(r.status, r.stderr).toBe(0);
    // Cleared, not merely "already reported": no violation is listed at all.
    expect(r.stderr).not.toContain('violation(s)');
    expect(r.stderr).not.toContain('src/cart');
  });

  it('the same in a session that was never blocked: the MCP-written .purpose is seen on the first Stop', async () => {
    const { root, bin } = repo();
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
    session(root, 's2b', ['src/cart/cart.ts']);
    await mcpAddComponent(root, { id: 'cart', description: 'Cart totals, doubled.' });
    const r = stop(root, bin, 's2b');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('violation(s)');
  });

  it('an uncommitted .purpose change that predates the session does not count', () => {
    const { root, bin } = repo();
    const purpose = path.join(root, 'src', '.purpose');
    fs.appendFileSync(purpose, '# left over from an earlier session\n');
    const old = new Date(Date.now() - 60 * 60 * 1000);
    fs.utimesSync(purpose, old, old);
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
    session(root, 's3', ['src/cart/cart.ts']);
    const r = stop(root, bin, 's3');
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain('src/cart -> src/.purpose');
  });

  it('a new, untracked covering .purpose written outside the ledger counts', () => {
    const { root, bin } = repo();
    fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(root, 'lib', 'util.ts'), 'export const u = 1;\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'lib');
    fs.writeFileSync(path.join(root, 'lib', 'util.ts'), 'export const u = 2;\n');
    session(root, 's4', ['lib/util.ts']);
    // nothing covers lib yet: that is Check 2's block
    expect(stop(root, bin, 's4').stderr).toContain('no .purpose documents them');
    fs.writeFileSync(path.join(root, 'lib', '.purpose'), 'version: 2.0.0\ncomponents:\n  util:\n    description: Helpers.\n    path: util.ts\n');
    const r = stop(root, bin, 's4');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('violation(s)');
  });

  // ── 9.0 phase 1 closing measurement, finding E: a NEW file was not judged ──
  // The judged set came from `git diff --name-only HEAD`, which lists tracked
  // files only: a source file created with Write gave exit 0 and silence.
  describe('a new, untracked source file the session made is judged like a modified one', () => {
    it('created through Write (in the ledger), covering .purpose untouched: Check 1 blocks and names the file', () => {
      const { root, bin } = repo();
      fs.writeFileSync(path.join(root, 'src', 'cart', 'discount.ts'), 'export const pct = 10;\n');
      session(root, 'n1', ['src/cart/discount.ts']);
      const r = stop(root, bin, 'n1');
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain('src/cart -> src/.purpose');
    });

    it('created in a directory nothing documents: Check 2 blocks', () => {
      const { root, bin } = repo();
      fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
      fs.writeFileSync(path.join(root, 'lib', 'util.ts'), 'export const u = 1;\n');
      session(root, 'n2', ['lib/util.ts']);
      const r = stop(root, bin, 'n2');
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain('no .purpose documents them');
      expect(r.stderr).toContain('lib');
    });

    it('with its covering .purpose updated it passes, with nothing said', () => {
      const { root, bin } = repo();
      fs.writeFileSync(path.join(root, 'src', 'cart', 'discount.ts'), 'export const pct = 10;\n');
      fs.appendFileSync(path.join(root, 'src', '.purpose'), '  discount:\n    description: Percent off.\n    path: cart/discount.ts\n');
      session(root, 'n3', ['src/cart/discount.ts', 'src/.purpose']);
      const r = stop(root, bin, 'n3');
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain('violation(s)');
    });

    it('no ledger (the session wrote through the shell): a new file written since the session started is judged, an older one is not', () => {
      const { root, bin } = repo();
      const started = (sid: string): void => {
        fs.writeFileSync(childSessionFile(root, `${sid}.started`), '');
        const at = new Date(Date.now() - 10 * 60 * 1000);
        fs.utimesSync(childSessionFile(root, `${sid}.started`), at, at);
      };
      // left over from before the session: someone else's
      fs.writeFileSync(path.join(root, 'src', 'cart', 'old.ts'), 'export const o = 1;\n');
      const old = new Date(Date.now() - 60 * 60 * 1000);
      fs.utimesSync(path.join(root, 'src', 'cart', 'old.ts'), old, old);
      started('n4');
      const quiet = stop(root, bin, 'n4');
      expect(quiet.status, quiet.stderr).toBe(0);
      expect(quiet.stderr).not.toContain('src/cart');

      fs.writeFileSync(path.join(root, 'src', 'cart', 'fresh.ts'), 'export const f = 1;\n');
      const r = stop(root, bin, 'n4');
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain('src/cart -> src/.purpose');
    });

    it('an untracked file this session did not make is not judged, and an ignored one never is', () => {
      const { root, bin } = repo();
      fs.writeFileSync(path.join(root, '.gitignore'), 'build/\n');
      git(root, 'add', '.gitignore');
      git(root, 'commit', '-qm', 'ignore');
      fs.writeFileSync(path.join(root, 'src', 'cart', 'theirs.ts'), 'export const t = 1;\n'); // another session's new file
      fs.mkdirSync(path.join(root, 'build'), { recursive: true });
      fs.writeFileSync(path.join(root, 'build', 'out.ts'), 'export const b = 1;\n');
      session(root, 'n5', ['build/out.ts', 'README.md']);
      const r = stop(root, bin, 'n5');
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain('violation(s)');
    });
  });

  // ── Finding F: Check 3 fired on a Map lookup ──
  describe('Check 3 (routes with no portal.yaml) matches route registrations only', () => {
    /** Edit cart.ts to `code`, with the covering .purpose updated so that only Check 3 can speak. */
    function edited(sid: string, code: string): { root: string; bin: string } {
      const made = repo();
      fs.writeFileSync(path.join(made.root, 'src', 'cart', 'cart.ts'), code);
      fs.appendFileSync(path.join(made.root, 'src', '.purpose'), '# updated\n');
      session(made.root, sid, ['src/cart/cart.ts', 'src/.purpose']);
      return made;
    }

    it('the measured false positive: `bySku.get(skuKey(sku))`, a Map lookup, is not a route', () => {
      const { root, bin } = edited('f1', [
        'const bySku = new Map<string, number>();',
        'export function findProduct(sku: string) {',
        '  const product = bySku.get(skuKey(sku));',
        '  if (!product) throw new Error(`unknown sku: ${sku}`);',
        '  return product;',
        '}',
        "export const level = (sku: string) => levels.get(findProduct(sku).sku) ?? 0;",
        "params.get('id'); headers.delete('x-trace'); cache.get(key);",
        "await axios.get('/api/users'); // a request, not a route",
        "// app.get('/commented-out', handler)",
        '',
      ].join('\n'));
      const r = stop(root, bin, 'f1');
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain('Route/endpoint');
    });

    const routes: Array<[string, string]> = [
      ['Express', "app.get('/orders', listOrders);"],
      ['a router with a path parameter', 'router.post("/orders/:id", updateOrder);'],
      ['a template-literal path', 'fastify.get(`/health`, ping);'],
      ['a NestJS decorator', "  @Get(':id')\n  find() {}"],
      ['a chained route', '  .route("/orders", get(handler))'],
    ];
    for (const [label, code] of routes) {
      it(`a true positive, ${label}: blocks and names the file`, () => {
        const { root, bin } = edited('f2', `${code}\n`);
        const r = stop(root, bin, 'f2');
        expect(r.status, r.stderr).toBe(2);
        expect(r.stderr).toContain('Route/endpoint patterns found in modified files but no portal.yaml exists');
        expect(r.stderr).toContain('src/cart/cart.ts');
      });
    }

    it('a route in a NEW file is seen too (finding E), and portal.yaml in the project answers it', () => {
      const { root, bin } = repo();
      fs.writeFileSync(path.join(root, 'src', 'cart', 'routes.ts'), "app.delete('/cart/:id', removeLine);\n");
      fs.appendFileSync(path.join(root, 'src', '.purpose'), '# updated\n');
      session(root, 'f3', ['src/cart/routes.ts', 'src/.purpose']);
      expect(stop(root, bin, 'f3').stderr).toContain('Route/endpoint patterns found');
      fs.writeFileSync(path.join(root, 'portal.yaml'), 'version: "1.0"\ngates: {}\nroutes: {}\n');
      const r = stop(root, bin, 'f3');
      expect(r.stderr).not.toContain('Route/endpoint');
    });
  });

  it('still one block per set of violations: the same set is advisory on the next turn', () => {
    const { root, bin } = repo();
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
    session(root, 's5', ['src/cart/cart.ts']);
    expect(stop(root, bin, 's5').status).toBe(2);
    const again = stop(root, bin, 's5');
    expect(again.status, again.stderr).toBe(0);
    expect(again.stderr).toContain('already reported this session');
    // the record of the blocked set is in the machine home, not in the project
    expect(fs.existsSync(childSessionFile(root, 's5.stop-fp'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm', '.sessions', 's5.stop-fp'))).toBe(false);
  });
});

// #project-root in the hooks: a session started in the home folder must not get
// session files under ~/.paradigm (the machine home is not a project).
describe('hooks pass by the home folder', () => {
  const SCRIPTS_DIR = path.dirname(COMMON_SH);
  const SHELL = process.platform === 'win32' ? process.env.PARADIGM_TEST_BASH || 'C:\\Program Files\\Git\\bin\\bash.exe' : 'sh';
  const posix = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p);
  let home = '';
  afterEach(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  function postwrite(cwd: string, file: string) {
    return spawnSync(SHELL, [posix(path.join(SCRIPTS_DIR, 'claude-code-postwrite.sh'))], {
      input: JSON.stringify({ session_id: 's-home', cwd, tool_name: 'Edit', tool_input: { file_path: file } }),
      cwd,
      env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: '' } as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
  }

  it('postwrite in the home writes no ledger there; in a project below the home it does', () => {
    home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-hook-home-')));
    fs.mkdirSync(path.join(home, '.paradigm', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(home, 'notes.txt'), 'a\n');
    expect(postwrite(home, path.join(home, 'notes.txt')).status).toBe(0);
    expect(fs.readdirSync(path.join(home, '.paradigm'))).toEqual(['agents']);

    const proj = path.join(home, 'code', 'app');
    fs.mkdirSync(path.join(proj, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'a.ts'), 'export {};\n');
    // SessionStart would have recorded where the project's state lives (under the learning home this run passes on)
    recordStateDir(home, proj, childState(proj), process.env.PARADIGM_LEARNING_HOME);
    expect(postwrite(proj, path.join(proj, 'a.ts')).status).toBe(0);
    // the ledger is in the project's machine home, never in the project
    expect(fs.readFileSync(childSessionFile(proj, 's-home.touched'), 'utf8')).toBe('a.ts\n');
    expect(fs.existsSync(path.join(proj, '.paradigm', '.sessions'))).toBe(false);
    expect(fs.readdirSync(path.join(home, '.paradigm'))).toEqual(['agents']);
  });
});

// ---------------------------------------------------------------------------
// 9.0: Check 7 (lore-required) is scoped to this session.
// Until 9.0 any lore file under today's UTC date folder satisfied it, whoever
// wrote it and whenever.
// ---------------------------------------------------------------------------
// @covers #stop-hook-9-rules:round-trip seen output
describe('Check 7 counts only lore this session recorded (9.0)', () => {
  const SID = 'lore-sid-1';
  const cleanups: Array<() => void> = [];
  afterEach(() => { for (const c of cleanups.splice(0)) c(); });

  /** Three changed source files with their .purpose, in a session whose start marker has the given age. */
  function sessionFixture(startedSecondsAgo: number): { rootDir: string; run: () => ReturnType<typeof parseHookOutput> } {
    const fx = seedFixture({
      rosterCompliance: false,
      purposes: { 'src/.purpose': 'version: 2.0.0\ncomponents:\n  foo:\n    description: bar\n' },
      sources: { 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 2;\n', 'src/c.ts': 'export const c = 3;\n' },
      modified: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/.purpose'],
    });
    cleanups.push(fx.cleanup);
    childHome(fx.rootDir);
    const started = childSessionFile(fx.rootDir, `${SID}.started`);
    fs.writeFileSync(started, '');
    const at = new Date(Date.now() - startedSecondsAgo * 1000);
    fs.utimesSync(started, at, at);
    const run = (): ReturnType<typeof parseHookOutput> => {
      const script = `set +e\ncd "${fx.rootDir}"\n. "${COMMON_SH}"\necho "===VIOLATION_COUNT==="\necho "$VIOLATION_COUNT"\necho "===VIOLATIONS==="\necho "$VIOLATIONS"\necho "===ADVISORY==="\necho "$ADVISORY"\necho "===HAS_COMPLIANCE_CLAIMANT==="\necho "$HAS_COMPLIANCE_CLAIMANT"\n`;
      const r = spawnSync('bash', ['-c', script], {
        env: { PATH: `${fx.binDir}:/usr/bin:/bin`, HOME: childHome(fx.rootDir), CWD: fx.rootDir, MODIFIED: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/.purpose'].join('\n'), PM_SID: SID },
        encoding: 'utf8',
      });
      return parseHookOutput(r.stdout);
    };
    return { rootDir: fx.rootDir, run };
  }

  /** A lore entry under today's date folder, with its modification time `secondsAgo` in the past. */
  function loreEntry(rootDir: string, secondsAgo: number): void {
    const dir = path.join(rootDir, '.paradigm', 'lore', 'entries', new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'L-earlier.lore');
    fs.writeFileSync(file, 'id: L-earlier\ntitle: another session\n');
    const at = new Date(Date.now() - secondsAgo * 1000);
    fs.utimesSync(file, at, at);
  }

  it("an entry another session wrote earlier today does not satisfy it", () => {
    const fx = sessionFixture(600);
    loreEntry(fx.rootDir, 3600); // an hour ago, before this session started
    expect(fx.run().violations).toContain('no lore entry');
  });

  it('an entry written after this session started satisfies it', () => {
    const fx = sessionFixture(600);
    loreEntry(fx.rootDir, 60);
    expect(fx.run().violations).not.toContain('no lore entry');
  });

  // @covers #hook-advisory:round-trip seen output
  it('a missed warn habit left by compliance-check is printed in the advisory (Check 8b)', () => {
    const fx = sessionFixture(600);
    loreEntry(fx.rootDir, 60);
    fs.writeFileSync(path.join(fx.rootDir, '.paradigm', '.habits-warned'), 'Record Lore for Significant Changes: 3 source files modified, no lore entry\n');
    const out = fx.run();
    expect(out.advisory).toContain('(warn) Habit(s) not followed:');
    expect(out.advisory).toContain('Record Lore for Significant Changes: 3 source files modified, no lore entry');
    expect(out.violations).not.toContain('Record Lore');
  });

  it('the lore writer\'s marker counts, so an entry kept outside the repo is seen', () => {
    const fx = sessionFixture(600);
    fs.writeFileSync(childSessionFile(fx.rootDir, 'lore-recorded'), '');
    expect(fx.run().violations).not.toContain('no lore entry');
    // a marker from before the session does not
    const old = sessionFixture(600);
    const marker = childSessionFile(old.rootDir, 'lore-recorded');
    fs.writeFileSync(marker, '');
    const at = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(marker, at, at);
    expect(old.run().violations).toContain('no lore entry');
  });
});
