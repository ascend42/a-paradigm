/**
 * Stop hook and background delegations (9.0.1). An agent launched with
 * `run_in_background` leaves a `<agent>.async` mark in the session's machine-home
 * folder. A mark newer than 30 minutes means the agent may still be running:
 * a failed claim is advisory while any such mark is fresh. A mark older than
 * 30 minutes is treated as absent (and removed) wherever the hook reads marks:
 * an agent the coordinator stopped never returns, so its mark stays.
 *
 * Every hook runs with cwd = its temp fixture; the state folder is the stub
 * CLI's `internal state-dir` answer (see hooks-stop-loop-guard.test.ts).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { learnPathStubLines, childHome, recordStateDir, stubLegacyFile, SHELL_TEST_TIMEOUT } from '../src/test-shell-utils.js';

vi.setConfig({ testTimeout: SHELL_TEST_TIMEOUT });

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const STUB_STATE = path.join('machine', 'stub', 'events');
const SID = 'sd';
const RUN = 'r-0e0e0e0e';
const THIRTY_ONE_MIN_AGO = () => new Date(Date.now() - 31 * 60 * 1000);
const TEN_MIN_AGO = () => new Date(Date.now() - 10 * 60 * 1000);

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

interface Fixture { root: string; bin: string; sessionDir: string; setReasons: (reasons: string[]) => void }

function fixture(files: string[] = ['src/a.ts']): Fixture {
  let sourceFiles = files;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-delegates9-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-delegates9-bin-'));
  dirs.push(root, bin);
  const rmds = path.join(bin, 'remediations.json');
  fs.writeFileSync(rmds, '[]');
  fs.writeFileSync(
    path.join(bin, 'paradigm'),
    `#!/bin/sh
${learnPathStubLines(path.join(bin, STUB_STATE))}case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) cat "${rmds}" ;;
esac
exit 0
`,
  );
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
  recordStateDir(childHome(root), root, path.join(bin, STUB_STATE));
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  fs.writeFileSync(path.join(root, 'README.md'), 'a\n');
  for (const f of sourceFiles) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), 'export const x = 1;\n');
  }
  // a .purpose for the source folder, so only the claim or the delegation is judged
  fs.writeFileSync(path.join(root, 'src', '.purpose'), 'name: src\ndescription: fixture source\ncomponents:\n  - id: fixture-src\n    description: fixture\n    file: a.ts\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'init');
  for (const f of sourceFiles) fs.writeFileSync(path.join(root, f), 'export const x = 2;\n');
  // the session also updates that .purpose, so the folder is documented
  fs.writeFileSync(path.join(root, 'src', '.purpose'), 'name: src\ndescription: fixture source, updated\ncomponents:\n  - id: fixture-src\n    description: fixture\n    file: a.ts\n');
  sourceFiles = [...sourceFiles, 'src/.purpose'];
  const setReasons = (reasons: string[]) =>
    fs.writeFileSync(
      rmds,
      JSON.stringify(reasons.map((reason, i) => ({ id: `rmd-${i}`, severity: 'guard', claimant: 'compliance', reason }))),
    );
  const sessionDir = path.join(bin, STUB_STATE, 'sessions', SID);
  // the session's own ledger of files it wrote through Write/Edit
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'touched'), sourceFiles.join('\n') + '\n');
  return { root, bin, sessionDir, setReasons };
}

function runStop(fx: Fixture): { status: number | null; stderr: string } {
  const input = { cwd: fx.root, hook_event_name: 'Stop', stop_hook_active: false, session_id: SID };
  const r = spawnSync('sh', [path.join(SCRIPTS, 'claude-code-stop.sh')], {
    input: JSON.stringify(input),
    cwd: fx.root,
    env: { PATH: `${fx.bin}:/usr/bin:/bin`, HOME: childHome(fx.root), PARADIGM_LEARNING_HOME: fx.bin },
    encoding: 'utf8',
  });
  return { status: r.status, stderr: r.stderr };
}

/** A failed claim from a receipt: the session's claims-failed file, in the machine home. */
function failClaim(fx: Fixture): void {
  fs.writeFileSync(path.join(fx.sessionDir, 'claims-failed'), `${RUN} paradigm:tester o1 tag-missing a.test.ts\n`);
}

/** A background delegation mark, written by the PostToolUse delegation hook. */
function asyncMark(fx: Fixture, agent: string, when: Date): string {
  const f = path.join(fx.sessionDir, `${agent}.async`);
  fs.writeFileSync(f, '');
  fs.utimesSync(f, when, when);
  return f;
}

describe('Stop hook: a failed claim while a background agent is still running', () => {
  // @covers #stop-loop-guard:round-trip seen output
  it('a fresh <agent>.async mark keeps a failed claim advisory', () => {
    const fx = fixture();
    failClaim(fx);
    asyncMark(fx, 'ag-live', TEN_MIN_AGO());
    const r = runStop(fx);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('receipt');
    expect(r.stderr).not.toContain('Paradigm compliance check failed');
  });

  it('a mark older than 30 minutes is treated as absent: the failed claim blocks again and the mark is removed', () => {
    const fx = fixture();
    failClaim(fx);
    const stale = asyncMark(fx, 'ag-stopped', THIRTY_ONE_MIN_AGO());
    const r = runStop(fx);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain('Paradigm compliance check failed');
    expect(fs.existsSync(stale)).toBe(false);
  });

  it('one stale mark does not hide a fresh one: the failed claim stays advisory', () => {
    const fx = fixture();
    failClaim(fx);
    const stale = asyncMark(fx, 'ag-stopped', THIRTY_ONE_MIN_AGO());
    asyncMark(fx, 'ag-live', TEN_MIN_AGO());
    const r = runStop(fx);
    expect(r.status, r.stderr).toBe(0);
    expect(fs.existsSync(stale)).toBe(false);
  });
});

describe('Stop hook: orchestration check while delegated agents have not returned', () => {
  // The orchestration check (Check 13) lives in paradigm-common.sh, outside this
  // task's files. These expectations hold once that check reads the marks.
  it('a fresh <agent>.async mark makes the magnitude check advisory and counts the delegated agents', () => {
    const fx = fixture(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    fs.writeFileSync(path.join(fx.sessionDir, 'touched'), 'src/a.ts\nsrc/b.ts\nsrc/c.ts\n');
    asyncMark(fx, 'ag-one', TEN_MIN_AGO());
    asyncMark(fx, 'ag-two', TEN_MIN_AGO());
    const r = runStop(fx);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('2 delegated agents have not returned yet');
    expect(r.stderr).not.toContain('without orchestration');
  });

  it('a mark older than 30 minutes does not count as a delegated agent: the check says no agent is running, and the mark is removed', () => {
    const fx = fixture(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    fs.writeFileSync(path.join(fx.sessionDir, 'touched'), 'src/a.ts\nsrc/b.ts\nsrc/c.ts\n');
    const stale = asyncMark(fx, 'ag-stopped', THIRTY_ONE_MIN_AGO());
    const r = runStop(fx);
    expect(r.stderr).toContain('without team orchestration');
    expect(r.stderr).not.toContain('have not returned yet');
    expect(fs.existsSync(stale)).toBe(false);
  });
});
