/**
 * Stop-hook loop guard. Claude Code sets `stop_hook_active: true` on a Stop
 * that follows a turn the Stop hook itself continued; Cursor sends
 * `loop_count`. A violation the agent cannot fix inside the turn used to block
 * every stop forever. Now an unchanged violation set (digits ignored) on such
 * a Stop — or a 4th consecutive block — ends the turn, logs
 * `stop-block-unresolved` to team-funnel.jsonl and keeps the marker. With a
 * session id the identical set stays advisory on later turns (hooks-severity);
 * without one the shared marker only serves the retry, so a fresh turn blocks.
 *
 * Violations come from Check 14 (a guard remediation served by a stub
 * `paradigm internal active-remediations`), so each test controls the exact
 * violation text. Every hook runs with cwd = its temp fixture.
 */
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { learnPathStubLines, childHome, recordStateDir, stubLegacyFile, SHELL_TEST_TIMEOUT } from '../src/test-shell-utils.js';

// Each test starts the real Stop hook two to four times (about a second each when the suite runs in parallel):
// the shell-test timeout the other hook suites use, not vitest's 5 s default.
vi.setConfig({ testTimeout: SHELL_TEST_TIMEOUT });

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
// The last blocked violation set and the Cursor retry counter are judging state: in the machine home
// (the stub CLI's `internal state-dir` answers <bin>/state/sessions), in the folder of a caller with
// no session id. Never in the workspace, where an agent could write them ahead of the hook.
const STUB_STATE = path.join('machine', 'stub', 'events');
const STATE = path.join(STUB_STATE, 'sessions', 'nosid');
const OLD_MARKER = path.join('.paradigm', '.stop-block-fingerprint');
// Scoped learning S2: the funnel row lands in the machine home, answered here by
// the stub CLI's `internal learn-path` as <bin>/state/team-funnel.jsonl.
const FUNNEL = path.join(STUB_STATE, 'team-funnel.jsonl');

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const fixtureBin = new Map<string, string>();

interface Fixture { root: string; bin: string; setReasons: (reasons: string[]) => void }

function fixture(): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-loopguard-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-loopguard-bin-'));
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
  // where SessionStart would have recorded this project's state: the folder the stub CLI answers with
  recordStateDir(childHome(root), root, path.join(bin, STUB_STATE));
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  fs.writeFileSync(path.join(root, 'README.md'), 'a\n');
  git('init', '-q');
  git('add', 'README.md');
  git('commit', '-qm', 'init');
  fs.writeFileSync(path.join(root, 'README.md'), 'b\n'); // a non-source change: only Check 14 fires
  const setReasons = (reasons: string[]) =>
    fs.writeFileSync(
      rmds,
      JSON.stringify(reasons.map((reason, i) => ({ id: `rmd-${i}`, severity: 'guard', claimant: 'compliance', reason }))),
    );
  fixtureBin.set(root, bin);
  return { root, bin, setReasons };
}

interface Run { status: number | null; stdout: string; stderr: string }

function runStop(fx: Fixture, input: object, opts: { script?: string; pathTail?: string; env?: Record<string, string> } = {}): Run {
  const r = spawnSync('sh', [path.join(SCRIPTS, opts.script ?? 'claude-code-stop.sh')], {
    input: JSON.stringify(input),
    cwd: fx.root, // the hook monitor writes under $PWD/.paradigm
    env: { PATH: `${fx.bin}:${opts.pathTail ?? '/usr/bin:/bin'}`, HOME: childHome(fx.root), PARADIGM_LEARNING_HOME: fx.bin, ...(opts.env ?? {}) },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const claude = (fx: Fixture, active: boolean, env?: Record<string, string>) =>
  runStop(fx, { cwd: fx.root, hook_event_name: 'Stop', stop_hook_active: active }, { env });

function unresolvedRows(root: string): Array<Record<string, unknown>> {
  expect(fs.existsSync(path.join(root, '.paradigm', 'events', 'team-funnel.jsonl'))).toBe(false); // legacy log frozen
  const f = path.join(fixtureBin.get(root)!, FUNNEL);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((r) => r.type === 'stop-block-unresolved');
}

const stateFile = (root: string, name: string) => path.join(fixtureBin.get(root)!, STATE, name);
const marker = (root: string) => {
  expect(fs.existsSync(path.join(root, OLD_MARKER))).toBe(false); // nothing is written to the workspace
  const f = stateFile(root, 'stop-fp');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : null;
};

describe('Claude Code Stop hook loop guard', () => {
  // @covers #stop-loop-guard:round-trip seen output
  it('(1) violation, no stop_hook_active → blocks and writes the marker', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    const r = claude(fx, false);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain('Paradigm compliance check failed');
    const m = marker(fx.root);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/^\d+ \d+$/);
    expect(m![1]).toBe('1');
  });

  // @covers #stop-loop-guard:unchanged-violation-ends-the-turn
  it('(2) active + same set → ends the turn, says unresolved, logs a funnel row', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(claude(fx, false).status).toBe(2);
    const r = claude(fx, true);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('unresolved after a fix attempt');
    expect(r.stderr).toContain('purpose missing for src/a');
    const rows = unresolvedRows(fx.root);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'stop-hook', violations: 1, consecutive: 1 });
    expect(rows[0].fingerprint).toBe(marker(fx.root)![0]);
    expect(marker(fx.root)).not.toBeNull(); // left in place
  });

  it('(3) active + changed set → blocks again', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(claude(fx, false).status).toBe(2);
    fx.setReasons(['portal gate missing for /api/x']);
    const r = claude(fx, true);
    expect(r.status, r.stderr).toBe(2);
    expect(marker(fx.root)![1]).toBe('2');
    expect(unresolvedRows(fx.root)).toHaveLength(0);
  });

  it('(4) only digits differ → same set → ends the turn', () => {
    const fx = fixture();
    fx.setReasons(['Task magnitude 5 >= 3 without orchestration']);
    expect(claude(fx, false).status).toBe(2);
    fx.setReasons(['Task magnitude 7 >= 3 without orchestration']);
    const r = claude(fx, true);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('unresolved after a fix attempt');
  });

  it('(5) consecutive cap: a changing set is released after 3 blocks', () => {
    const fx = fixture();
    const statuses: Array<number | null> = [];
    for (let i = 0; i < 4; i++) {
      fx.setReasons([`problem ${'abcd'[i]}`]);
      statuses.push(claude(fx, i > 0).status);
    }
    expect(statuses).toEqual([2, 2, 2, 0]);
    expect(unresolvedRows(fx.root)[0]).toMatchObject({ consecutive: 3 });
  });

  it('(6) without a session id a fresh turn after an unresolved release blocks again; PARADIGM_OVERRIDE unchanged', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(claude(fx, false).status).toBe(2);
    expect(claude(fx, true).status).toBe(0);
    const fresh = claude(fx, false);
    expect(fresh.status, fresh.stderr).toBe(2);
    expect(fresh.stderr).toContain('Paradigm compliance check failed');
    expect(marker(fx.root)![1]).toBe('1');
    // overriding the remediation removes the violation → pass, marker cleared
    const over = claude(fx, false, { PARADIGM_OVERRIDE: 'rmd-0' });
    expect(over.status, over.stderr).toBe(0);
    expect(marker(fx.root)).toBeNull();
    expect(fs.readFileSync(path.join(fx.root, '.paradigm', 'events', 'overrides.jsonl'), 'utf8')).toContain('"remediation_id":"rmd-0"');
  });

  it('(7) a passing run removes the marker', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(claude(fx, false).status).toBe(2);
    expect(marker(fx.root)).not.toBeNull();
    fx.setReasons([]);
    expect(claude(fx, true).status).toBe(0);
    expect(marker(fx.root)).toBeNull();
  });

  it('(7b) no modifications removes the marker', () => {
    const fx = fixture();
    fs.mkdirSync(path.dirname(stateFile(fx.root, 'stop-fp')), { recursive: true });
    fs.writeFileSync(stateFile(fx.root, 'stop-fp'), '1 2\n1\n');
    fs.writeFileSync(path.join(fx.root, 'README.md'), 'a\n'); // back to HEAD
    expect(claude(fx, false).status).toBe(0);
    expect(marker(fx.root)).toBeNull();
  });

  describe('(8) without jq', () => {
    let noJq = '';
    beforeAll(() => {
      noJq = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-loopguard-nojq-'));
      for (const d of ['/usr/bin', '/bin']) {
        for (const name of fs.readdirSync(d)) {
          if (name === 'jq' || fs.existsSync(path.join(noJq, name))) continue;
          try { fs.symlinkSync(path.join(d, name), path.join(noJq, name)); } catch { /* skip unreadable */ }
        }
      }
    });
    afterAll(() => fs.rmSync(noJq, { recursive: true, force: true }));

    it('grep fallback parses stop_hook_active', () => {
      expect(fs.existsSync(path.join(noJq, 'jq'))).toBe(false);
      const fx = fixture();
      fx.setReasons(['purpose missing for src/a']);
      const input = (active: boolean) => ({ cwd: fx.root, hook_event_name: 'Stop', stop_hook_active: active });
      expect(runStop(fx, input(false), { pathTail: noJq }).status).toBe(2);
      const r = runStop(fx, input(true), { pathTail: noJq });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain('unresolved after a fix attempt');
    });
  });
});

describe('Cursor stop hook loop guard', () => {
  const cursor = (fx: Fixture, loopCount?: number) =>
    runStop(fx, { workspace_roots: [fx.root], ...(loopCount === undefined ? {} : { loop_count: loopCount }) }, { script: 'cursor-stop.sh' });

  it('(9) loop_count is honoured: same set on a retry ends the loop', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    const first = cursor(fx, 0);
    expect(first.status, first.stderr).toBe(2);
    expect(first.stdout).toContain('followup_message');
    // loop_count drives the count: no file counter is written
    expect(fs.existsSync(stateFile(fx.root, 'cursor-stop-loop'))).toBe(false);
    expect(fs.existsSync(path.join(fx.root, '.paradigm', '.stop-hook-active'))).toBe(false);
    const retry = cursor(fx, 1);
    expect(retry.status, retry.stderr).toBe(0);
    expect(retry.stderr).toContain('unresolved after a fix attempt');
    expect(unresolvedRows(fx.root)[0]).toMatchObject({ consecutive: 1 });
  });

  it('(9b) loop_count 0 with a stale marker still blocks (fresh turn)', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(cursor(fx, 0).status).toBe(2);
    expect(cursor(fx, 0).status).toBe(2);
  });

  it('(9c) loop_count >= 3 hits the cap', () => {
    const fx = fixture();
    fx.setReasons(['changing problem']);
    const r = cursor(fx, 3);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('max retries (3)');
  });

  it('(9d) without loop_count the file counter still drives retries', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    expect(cursor(fx).status).toBe(2);
    expect(fs.readFileSync(stateFile(fx.root, 'cursor-stop-loop'), 'utf8').trim()).toBe('1');
    expect(fs.existsSync(path.join(fx.root, '.paradigm', '.stop-hook-active'))).toBe(false);
    const retry = cursor(fx);
    expect(retry.status, retry.stderr).toBe(0);
    expect(retry.stderr).toContain('unresolved after a fix attempt');
    expect(fs.existsSync(stateFile(fx.root, 'cursor-stop-loop'))).toBe(false);
  });

  it('(9e) a retry counter or a violation set written into the workspace ahead of the hook changes nothing', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    const first = cursor(fx);
    expect(first.status, first.stderr).toBe(2);
    const set = fs.readFileSync(stateFile(fx.root, 'stop-fp'), 'utf8');
    fs.rmSync(path.join(fixtureBin.get(fx.root)!, STUB_STATE, 'sessions'), { recursive: true, force: true });
    // what an agent with write access to the workspace could leave: "3 retries done", and the set itself
    fs.writeFileSync(path.join(fx.root, '.paradigm', '.stop-hook-active'), '3\n');
    fs.writeFileSync(path.join(fx.root, OLD_MARKER), set);
    const r = cursor(fx);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).not.toContain('max retries');
    expect(r.stderr).not.toContain('unresolved after a fix attempt');
  });
});

describe('the Claude Code Stop hook reads no verdict state from the workspace', () => {
  // a session is judged on the files its own Write/Edit ledger lists
  const withSid = (fx: Fixture, sid: string, active: boolean, ledger = true) => {
    // the ledger is in the session's machine-home folder (#session-state)
    if (ledger) fs.writeFileSync(stubLegacyFile(path.join(fx.bin, STUB_STATE), `${sid}.touched`), 'README.md\n');
    return runStop(fx, { cwd: fx.root, hook_event_name: 'Stop', stop_hook_active: active, session_id: sid });
  };

  it('a violation set written to .paradigm/.sessions/<session>.stop-fp ahead of the hook does not turn the block into an advisory', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    // learn the set the hook computes, from a first session
    expect(withSid(fx, 'sa', false).status).toBe(2);
    const set = fs.readFileSync(path.join(fixtureBin.get(fx.root)!, STUB_STATE, 'sessions', 'sa', 'stop-fp'), 'utf8');
    // a second session finds that set where the hook used to keep it, in the workspace
    fs.mkdirSync(path.join(fx.root, '.paradigm', '.sessions'), { recursive: true });
    fs.writeFileSync(path.join(fx.root, '.paradigm', '.sessions', 'sb.stop-fp'), set);
    fs.writeFileSync(path.join(fx.root, OLD_MARKER), set);
    const r = withSid(fx, 'sb', false);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain('Paradigm compliance check failed');
    expect(r.stderr).not.toContain('already reported this session');
    // the session's own record, in the machine home, is what makes the same set advisory next turn
    const again = withSid(fx, 'sb', false);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stderr).toContain('already reported this session');
  });
  it('with no machine home known the hook holds nothing and says why: no ledger to judge by, nowhere to remember a block', () => {
    const fx = fixture();
    fx.setReasons(['purpose missing for src/a']);
    // no lookup file, and a CLI that cannot say where the state is
    fs.rmSync(path.join(childHome(fx.root), '.paradigm'), { recursive: true, force: true });
    fs.writeFileSync(path.join(fx.bin, 'paradigm'), fs.readFileSync(path.join(fx.bin, 'paradigm'), 'utf8').replace('"$2" = state-dir', '"$2" = state-dir-unknown'));
    // a ledger in the workspace is not a ledger
    fs.mkdirSync(path.join(fx.root, '.paradigm', '.sessions'), { recursive: true });
    fs.writeFileSync(path.join(fx.root, '.paradigm', '.sessions', 'sc.touched'), 'README.md\n');
    const r = withSid(fx, 'sc', false, false);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('no machine state folder could be resolved');
    expect(r.stderr).not.toContain('Paradigm compliance check failed');
    expect(fs.existsSync(path.join(fx.root, '.paradigm', '.sessions', 'sc.stop-fp'))).toBe(false);
    expect(fs.existsSync(path.join(fx.root, OLD_MARKER))).toBe(false);
  });
});
