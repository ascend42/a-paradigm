// @covers #team-invocation-gates:round-trip seen output
// @covers $first-edit-ledger-push:file-viewed-through-the-shell
// @covers $first-edit-ledger-push:trap-file-written-second
// @covers $receipt-claim-hold:false-done-names-unchanged-file
/**
 * The hook side of the handoff run 3 fixes (Paradigm 9.0) and of the Stop
 * hold for a failed receipt claim (slice 4.3). The hook scripts run as files,
 * against a hand-made compiled brief index and a stub `paradigm`, with HOME
 * pointed at an empty folder. Nothing here starts the real CLI.
 *
 *   A3  the after-write push goes to the first write of EACH file whose brief
 *       carries a trap, capped; a file with no trap keeps the once-per-session rule
 *   A4  a file viewed through the shell gets its brief on PreToolUse Bash
 *   A5  a brief that carries a trap does not count against the Read cap of 3
 *   A7  the shell channel does not call the index stale because of its own write
 *   A8  brief_chars counts what was delivered
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, stubStateFile, tempDir } from '../src/test-shell-utils.js';
import { legacySessionName } from '../../paradigm-mcp/src/utils/session-state.js';
import { briefHookLine } from '../../paradigm-mcp/src/utils/brief-index.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Gate { status: number | null; stdout: string; stderr: string }
const PAST = new Date(Date.now() - 60 * 60 * 1000);
const gitIn = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });

/** A `paradigm` that answers `internal ledger-slice` (recording its arguments), `internal learn-path` and `enforcement resolve`. */
function stub(enforcement: Record<string, string> = {}): { bin: string; calls: () => string[]; rows: () => Array<Record<string, any>> } {
  const bin = tempDir('paradigm-run3-bin-');
  const state = tempDir('paradigm-run3-state-');
  judgeState = state;
  dirs.push(bin, state);
  fs.writeFileSync(
    path.join(bin, 'paradigm'),
    `#!/bin/sh
${learnPathStubLines(state)}if [ "$1" = internal ] && [ "$2" = ledger-slice ]; then
  shift 2
  printf '%s\\n' "$*" >> "${shellPath(path.join(bin, 'calls'))}"
  case " $* " in *" --channel bash "*) E=PostToolUse ;; *) E=PreToolUse ;; esac
  F=""
  for a in "$@"; do case "$a" in --file=*) F=\${a#--file=} ;; esac; done
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"[paradigm] Ledger STUB %s"}}\\n' "$E" "$F"
  printf 'ledger-slice-meta slice=full edges=derived owner=explicit traps=1 checks=0 dropped=0 chars=77\\n'
  exit 0
fi
case "$1" in
  enforcement) echo '${JSON.stringify(enforcement)}' ;;
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`,
  );
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  return {
    bin,
    calls: () => (fs.existsSync(path.join(bin, 'calls')) ? fs.readFileSync(path.join(bin, 'calls'), 'utf8').trim().split('\n') : []),
    rows: () => {
      const f = path.join(state, 'team-funnel.jsonl');
      return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    },
  };
}

/** A git project with a resolved team gate (so no reminder is in play), source files older than the index. */
function project(files: string[]): string {
  const root = tempDir('paradigm-run3-');
  dirs.push(root);
  fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  // the gate's credit is read from the machine home only: a marker in the workspace counts for nothing (#session-state)
  if (judgeState) {
    fs.mkdirSync(path.join(judgeState, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(judgeState, 'sessions', 'orchestrated'), '{"type":"orchestrated","verdicts":1,"source":"delegation"}');
  }
  fs.writeFileSync(path.join(root, '.gitignore'), '.paradigm/\n');
  for (const rel of files) {
    const file = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'export const x = 1;\n');
    const t = new Date(PAST.getTime() - 60 * 60 * 1000);
    fs.utimesSync(file, t, t);
  }
  gitIn(root, 'init', '-q');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'init');
  // what SessionStart records, so the quick readers find the state with builtins
  if (judgeState) recordStateDir(childHome(root), root, judgeState);
  return root;
}

/** A compiled index written by hand in the stored shape, an hour old, with the session's trust marker. */
function briefIndex(root: string, entries: Record<string, { text: string; traps?: number; depTraps?: number; description?: 'cut' }>, sids: string[]): void {
  const dir = path.join(root, '.paradigm', '.brief');
  for (const [rel, e] of Object.entries(entries)) {
    const file = path.join(dir, 'f', ...`${rel}.b`.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const meta = `brief-entry 1 kind=full slice=full edges=derived owner=explicit traps=${e.traps ?? 0} checks=0 dropped=0 chars=${e.text.length}` +
      (e.depTraps ? ` deptraps=${e.depTraps}` : '') + (e.description ? ' description=cut' : '');
    fs.writeFileSync(file, `${meta}\n${briefHookLine(e.text)}\n`);
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index'), `paradigm-brief-index 1\nroot ${shellPath(fs.realpathSync(root))}\nbuilt x\n`);
  fs.utimesSync(path.join(dir, 'index'), PAST, PAST);
  for (const sid of sids) fs.writeFileSync(path.join(root, '.paradigm', '.sessions', `${sid}.brief-ok`), '');
}

function run(script: string, args: string[], root: string, input: object, bin: string, env: Record<string, string> = {}): Gate {
  const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script)), ...args], {
    input: JSON.stringify({ cwd: root, ...input }),
    cwd: root,
    env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root), ...env },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const context = (r: Gate, event: 'PreToolUse' | 'PostToolUse' = 'PreToolUse'): string => {
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toBe('');
  expect(r.stdout.trim().split('\n')).toHaveLength(1);
  const out = JSON.parse(r.stdout);
  expect(Object.keys(out.hookSpecificOutput).sort()).toEqual(['additionalContext', 'hookEventName']); // never a permission decision
  expect(out.hookSpecificOutput.hookEventName).toBe(event);
  return out.hookSpecificOutput.additionalContext as string;
};
const silent = (r: Gate): void => {
  expect(r.status, r.stderr).toBe(0);
  expect(r.stdout).toBe('');
  expect(r.stderr).toBe('');
};
/** The machine-home state dir of the last stub made: the stub answers `internal state-dir` with it. */
let judgeState = '';
/** A session file by its pre-9.0 name: the ones that judge agents live in the machine home now (#session-state). */
const marker = (root: string, name: string): string => {
  const n = legacySessionName(name);
  return n.moved ? stubStateFile(judgeState, n.session, n.rest) : path.join(root, '.paradigm', '.sessions', name);
};
const log = (root: string, name: string): string[] => (fs.existsSync(marker(root, name)) ? fs.readFileSync(marker(root, name), 'utf8').trim().split('\n') : []);

const read = (root: string, rel: string, sid: string, bin: string, env?: Record<string, string>): Gate =>
  run('claude-code-team-gate.sh', ['read'], root, { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: path.join(root, ...rel.split('/')) } }, bin, env);
const edit = (root: string, rel: string, sid: string, bin: string, env?: Record<string, string>): Gate =>
  run('claude-code-team-gate.sh', [], root, { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, ...rel.split('/')) } }, bin, env);
/** PreToolUse Bash, as the hook entry runs it: the baseline script, which hands a viewer command on. */
const preBash = (root: string, command: string, sid: string, bin: string, extra: object = {}, env?: Record<string, string>): Gate =>
  run('claude-code-precommit.sh', [], root, { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, ...extra }, bin, env);
const postBash = (root: string, command: string, sid: string, bin: string): Gate =>
  run('claude-code-team-gate.sh', [], root, { session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: '', stderr: '' } }, bin);

describe('A5: a brief that carries a trap does not count against the Read cap of 3 (its own cap: 6)', () => {
  it('three plain briefs spend the plain cap; trap briefs still arrive, six at the most; the plain cap is not spent by them', () => {
    const cli = stub();
    const plain = ['p1', 'p2', 'p3', 'p4'].map((n) => `src/${n}.ts`);
    const trap = ['t1', 't2', 't3', 't4', 't5', 't6', 't7'].map((n) => `src/${n}.ts`);
    const root = project([...plain, ...trap]);
    const entries: Record<string, { text: string; traps?: number; depTraps?: number }> = {};
    for (const f of plain) entries[f] = { text: `brief ${f}` };
    // a trap of its own, or one of what it depends on
    trap.forEach((f, i) => { entries[f] = i % 2 === 0 ? { text: `brief ${f}`, traps: 1 } : { text: `brief ${f}`, depTraps: 2 }; });
    briefIndex(root, entries, ['cap']);
    // trap briefs first: they do not use up the plain cap
    for (const f of trap.slice(0, 4)) expect(context(read(root, f, 'cap', cli.bin))).toBe(`brief ${f}`);
    for (const f of plain.slice(0, 3)) expect(context(read(root, f, 'cap', cli.bin))).toBe(`brief ${f}`);
    silent(read(root, plain[3], 'cap', cli.bin)); // the plain cap of 3
    // the plain cap is spent and a trap brief still arrives
    expect(context(read(root, trap[4], 'cap', cli.bin))).toBe(`brief ${trap[4]}`);
    expect(context(read(root, trap[5], 'cap', cli.bin))).toBe(`brief ${trap[5]}`);
    silent(read(root, trap[6], 'cap', cli.bin)); // the trap cap of 6
    expect(log(root, 'cap.trap-briefs')).toEqual(trap.slice(0, 6));
    expect(cli.rows().filter((r) => r.type === 'brief').map((r) => r.trap === true)).toEqual([true, true, true, true, false, false, false, true, true]);
    // both caps can be set; 0 for the read cap still turns the channel off
    const root2 = project([...plain, ...trap]);
    briefIndex(root2, entries, ['cap2']);
    expect(context(read(root2, trap[0], 'cap2', cli.bin, { PARADIGM_BRIEF_TRAP_MAX: '1' }))).toBe(`brief ${trap[0]}`);
    silent(read(root2, trap[1], 'cap2', cli.bin, { PARADIGM_BRIEF_TRAP_MAX: '1' }));
    silent(read(root2, trap[2], 'cap2', cli.bin, { PARADIGM_BRIEF_MAX: '0' }));
    expect(cli.calls()).toHaveLength(0); // no process for any of it
  }, SHELL_TEST_TIMEOUT);
});

describe('A4: a file viewed through the shell before being written gets its brief on PreToolUse Bash', () => {
  const BRIEF = '[paradigm] Brief for src/a.ts (before you change it)\nTraps:\n- Keys use the catalog spelling.';
  function fixture(sid: string) {
    const cli = stub();
    const root = project(['src/a.ts', 'src/b.ts', 'src/sub/c.ts', 'README.md']);
    briefIndex(root, { 'src/a.ts': { text: BRIEF, traps: 1 }, 'src/b.ts': { text: 'brief b' }, 'src/sub/c.ts': { text: 'brief c' } }, [sid]);
    // a baseline already taken: the script's own work is done, so only the view can print
    fs.writeFileSync(marker(root, `${sid}.bash-baseline`), '#nogit\n');
    return { cli, root };
  }

  it('cat, head, tail, less, bat and `sed -n <lines>p` with one path: the brief, once, under the Read claim', () => {
    for (const [i, command] of ['cat src/a.ts', 'head -n 40 src/a.ts', 'tail -20 src/a.ts', 'less src/a.ts', 'bat --plain src/a.ts', 'sed -n 1,80p src/a.ts', 'cat -n ./src/a.ts'].entries()) {
      const { cli, root } = fixture(`v${i}`);
      const first = preBash(root, command, `v${i}`, cli.bin);
      expect(context(first), command).toBe(BRIEF);
      expect(first.stdout).toBe(`${briefHookLine(BRIEF)}\n`); // the stored line, as it is
      // once per file per run: the same view, a Read of it, and its first edit say nothing more
      silent(preBash(root, command, `v${i}`, cli.bin));
      silent(read(root, 'src/a.ts', `v${i}`, cli.bin));
      silent(edit(root, 'src/a.ts', `v${i}`, cli.bin));
      expect(log(root, `v${i}.briefs`)).toEqual([`read ${BRIEF.length} fresh src/a.ts`, 'write 1 read src/a.ts']);
      expect(fs.existsSync(marker(root, `v${i}.bc.src%a.ts`))).toBe(true);
      expect(cli.rows()[0]).toMatchObject({ type: 'brief', channel: 'read', via: 'shell', file: 'a.ts', delivered: 'read', brief_chars: BRIEF.length, trap: true });
      expect(cli.calls()).toHaveLength(0); // the CLI was never started
    }
    // an absolute path, and a path relative to a cwd below the root
    const { cli, root } = fixture('vabs');
    expect(context(preBash(root, `cat ${shellPath(path.join(root, 'src', 'b.ts'))}`, 'vabs', cli.bin))).toBe('brief b');
    expect(context(preBash(root, 'head c.ts', 'vabs', cli.bin, { cwd: path.join(root, 'src', 'sub') }, { CLAUDE_PROJECT_DIR: root }))).toBe('brief c');
    // inside a subagent the claim is the subagent's own
    expect(context(preBash(root, 'cat src/a.ts', 'vabs', cli.bin, { agent_id: 'sub1', agent_type: 'paradigm:builder' }))).toBe(BRIEF);
    expect(log(root, 'vabs.sub1.briefs')).toEqual([`read ${BRIEF.length} fresh src/a.ts`]);
  }, SHELL_TEST_TIMEOUT);

  it('anything more complicated does nothing: pipes, lists, redirects, substitutions, quotes, globs, two paths, other commands, paths outside', () => {
    const { cli, root } = fixture('vno');
    const outside = shellPath(path.join(path.dirname(root), 'elsewhere', 'a.ts'));
    for (const command of [
      'cat src/a.ts | grep x', 'cat src/a.ts > src/b.ts', 'cat src/a.ts >> out.txt', 'cat src/a.ts && rm -rf src', 'cat src/a.ts; echo done', 'cat $(echo src/a.ts)',
      'cat `echo src/a.ts`', 'cat "src/a.ts"', "cat 'src/a.ts'", 'cat src/*.ts', 'cat src/a.ts src/b.ts', 'cat ../outside.ts', 'cat src/../src/a.ts', `cat ${outside}`,
      'cat ~/x.ts', 'cat $HOME/x.ts', 'cat src/a.ts &', 'sed -i s/x/y/ src/a.ts', 'sed -n /x/p src/a.ts', 'sed -n 1,5p', 'sed 1,5p src/a.ts', 'grep x src/a.ts', 'ls src/a.ts',
      'cat', 'cat -n', 'head -n src/a.ts 5 extra', 'cat README.md', 'cat src/a.test.ts', 'cat <src/a.ts', 'cat {src/a.ts}', 'cat src/a.ts # look', 'cat src/a.ts\nrm x', 'cat\tsrc/a.ts',
    ]) {
      silent(preBash(root, command, 'vno', cli.bin));
    }
    expect(log(root, 'vno.briefs')).toEqual([]);
    // the kill switches of the Read channel are the view's too
    for (const env of [{ PARADIGM_BRIEF_READ: 'off' }, { PARADIGM_BRIEF: 'off' }, { PARADIGM_LEDGER_PUSH: 'off' }]) silent(preBash(root, 'cat src/a.ts', 'vno', cli.bin, {}, env));
    // a session the SessionStart hook did not mark is not trusted with the index
    silent(preBash(root, 'cat src/a.ts', 'other-session', cli.bin));
    // one hook object per event: when a relay line is printed, the view waits for the next command
    fs.writeFileSync(marker(root, 'vno.pending'), 'BLOCKER from paradigm:builder (r-0a0a0a0a): slow vitest. The work is not done; its report has the detail.\n');
    expect(context(preBash(root, 'cat src/a.ts', 'vno', cli.bin))).toContain('Paradigm relay');
    expect(context(preBash(root, 'cat src/a.ts', 'vno', cli.bin))).toBe(BRIEF);
    expect(cli.calls()).toHaveLength(0);
  }, SHELL_TEST_TIMEOUT);
});

describe('A3: the after-write push goes to the first write of each file whose brief carries a trap', () => {
  it('edit channel: the session\'s one push is spent on the first file; a later trap file still gets its push, a later plain file does not; three at the most', () => {
    const cli = stub();
    const files = ['src/first.ts', 'src/plain.ts', 'src/t1.ts', 'src/t2.ts', 'src/t3.ts', 'src/t4.ts', 'src/readme.ts'];
    const root = project(files);
    briefIndex(root, {
      'src/first.ts': { text: 'b' }, 'src/plain.ts': { text: 'b' },
      'src/t1.ts': { text: 'b', traps: 1 }, 'src/t2.ts': { text: 'b', depTraps: 1 }, 'src/t3.ts': { text: 'b', traps: 2 }, 'src/t4.ts': { text: 'b', traps: 1 },
      'src/readme.ts': { text: 'brief readme', traps: 1 },
    }, ['w']);
    expect(context(edit(root, 'src/first.ts', 'w', cli.bin))).toBe('[paradigm] Ledger STUB src/first.ts');
    silent(edit(root, 'src/plain.ts', 'w', cli.bin)); // no trap: once per session, as in 8.5
    expect(context(edit(root, 'src/t1.ts', 'w', cli.bin))).toBe('[paradigm] Ledger STUB src/t1.ts');
    silent(edit(root, 'src/t1.ts', 'w', cli.bin)); // its first write only
    // a trap file whose brief this run already has (a Read) is not pushed again
    expect(context(read(root, 'src/readme.ts', 'w', cli.bin))).toBe('brief readme');
    silent(edit(root, 'src/readme.ts', 'w', cli.bin));
    expect(context(edit(root, 'src/t2.ts', 'w', cli.bin))).toBe('[paradigm] Ledger STUB src/t2.ts');
    expect(context(edit(root, 'src/t3.ts', 'w', cli.bin))).toBe('[paradigm] Ledger STUB src/t3.ts');
    silent(edit(root, 'src/t4.ts', 'w', cli.bin)); // the cap of 3
    expect(log(root, 'w.trap-pushed')).toEqual(['src/t1.ts', 'src/t2.ts', 'src/t3.ts']);
    expect(cli.calls().map((c) => /--file=(\S+)/.exec(c)![1])).toEqual(['src/first.ts', 'src/t1.ts', 'src/t2.ts', 'src/t3.ts']);
    expect(cli.calls().filter((c) => c.includes('--first'))).toHaveLength(1);
    // the rows: each push is an edit delivery after the write, and the earlier read is said on its write's row
    const writes = cli.rows().filter((r) => r.type === 'edit-advisory').map((r) => [r.file, r.delivered ?? null, r.before_write ?? null]);
    expect(writes).toEqual([['first.ts', 'edit', false], ['t1.ts', 'edit', false], ['readme.ts', 'read', true], ['t2.ts', 'edit', false], ['t3.ts', 'edit', false]]);
    // a subagent has its own count; the cap can be set, and 0 is the 8.5 behaviour
    const sub = (rel: string, env?: Record<string, string>): Gate =>
      run('claude-code-team-gate.sh', [], root, { session_id: 'w', agent_id: 'sub1', agent_type: 'paradigm:builder', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, ...rel.split('/')) } }, cli.bin, env);
    expect(context(sub('src/first.ts'))).toBe('[paradigm] Ledger STUB src/first.ts');
    silent(sub('src/t4.ts', { PARADIGM_TRAP_PUSH_MAX: '0' }));
    expect(context(sub('src/t3.ts'))).toBe('[paradigm] Ledger STUB src/t3.ts');
    // with no compiled index nothing is known about traps: once per session
    const bare = project(['src/first.ts', 'src/t1.ts']);
    expect(context(edit(bare, 'src/first.ts', 'nb', cli.bin))).toContain('src/first.ts');
    silent(edit(bare, 'src/t1.ts', 'nb', cli.bin));
  }, SHELL_TEST_TIMEOUT);

  it('shell channel: after the push is spent, a command that can write a trap file still gets its push; of several new files the trap file is chosen; A7: the index is not called stale for it', () => {
    const cli = stub();
    const root = project(['src/a.ts']);
    briefIndex(root, { 'src/trap.ts': { text: 'b', traps: 1 }, 'src/trap2.ts': { text: 'b', depTraps: 1 } }, ['sh']);
    const sid = 'sh';
    silent(preBash(root, 'true', sid, cli.bin)); // the baseline
    const writeFile = (rel: string): void => fs.writeFileSync(path.join(root, ...rel.split('/')), 'export const y = 2;\n');
    // one command writes a plain file and a trap file: the push goes to the trap file
    writeFile('src/aa-plain.ts');
    writeFile('src/trap.ts');
    expect(context(postBash(root, 'cat > src/aa-plain.ts <<EOF', sid, cli.bin), 'PostToolUse')).toBe('[paradigm] Ledger STUB src/trap.ts');
    expect(cli.calls()[0]).toContain('--others 1');
    // A7: the file is newer than the index because this command wrote it; the row and the log say fresh
    expect(cli.rows().at(-1)).toMatchObject({ type: 'edit-advisory', channel: 'bash', file: 'trap.ts', delivered: 'bash', before_write: false, index: 'fresh', brief_chars: 77 });
    expect(log(root, 'sh.briefs')).toEqual(['bash 77 fresh src/trap.ts', 'write 0 bash src/trap.ts']);
    // the session's push is spent. A command that cannot write leaves at once; a later plain file is not reported
    writeFile('src/later-plain.ts');
    silent(postBash(root, 'ls -la', sid, cli.bin));
    silent(postBash(root, 'echo x > src/later-plain.ts', sid, cli.bin));
    // a later trap file is
    writeFile('src/trap2.ts');
    silent(postBash(root, 'ls src', sid, cli.bin)); // not a writing command: not looked at
    expect(context(postBash(root, 'sed -i s/x/y/ src/trap2.ts', sid, cli.bin), 'PostToolUse')).toBe('[paradigm] Ledger STUB src/trap2.ts');
    expect(log(root, 'sh.trap-pushed')).toEqual(['src/trap2.ts']);
    expect(cli.calls()).toHaveLength(2);
    expect(cli.rows().at(-1)).toMatchObject({ channel: 'bash', file: 'trap2.ts', index: 'fresh' });
  }, SHELL_TEST_TIMEOUT);
});

describe('A8 and A9 in the read row', () => {
  it('brief_chars counts the line the hook added; a description the budget cut is said in the row', () => {
    const cli = stub();
    const root = project(['src/a.ts', 'src/b.ts']);
    briefIndex(root, { 'src/a.ts': { text: 'brief a' }, 'src/b.ts': { text: 'brief b', description: 'cut' } }, ['r']);
    const now = new Date();
    fs.utimesSync(path.join(root, 'src', 'a.ts'), now, now); // changed after the index was built
    const STALE = '(This file changed after the scan this brief was built from: run `paradigm reindex` to refresh it.)';
    const text = context(read(root, 'src/a.ts', 'r', cli.bin));
    expect(text).toBe(`brief a\n${STALE}`);
    expect(cli.rows()[0]).toMatchObject({ file: 'a.ts', index: 'stale', brief_chars: text.length });
    expect(context(read(root, 'src/b.ts', 'r', cli.bin))).toBe('brief b');
    expect(cli.rows()[1]).toMatchObject({ file: 'b.ts', description: 'cut', brief_chars: 'brief b'.length });
    expect(cli.rows()[0]).not.toHaveProperty('description');
  }, SHELL_TEST_TIMEOUT);
});

describe('the Stop hold for a failed receipt claim', () => {
  const ALL_OFF = Object.fromEntries(['purpose-coverage', 'purpose-exists', 'portal-gates', 'aspect-anchors', 'purpose-freshness', 'aspect-advisory', 'lore-required', 'habits-blocking',
    'purpose-required-patterns', 'drift-detection', 'portal-compliance', 'orchestration-required'].map((id) => [id, 'off']));
  const SID = 'stop-1';
  const LINE = 'r-0a1b2c3d paradigm:builder c1 file-unchanged fulfil.ts';
  function fixture(severity: string) {
    const cli = stub({ ...ALL_OFF, 'receipt-claims': severity });
    const root = project(['src/a.ts']);
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const x = 2;\n'); // the session changed source
    fs.writeFileSync(marker(root, `${SID}.touched`), 'src/a.ts\n');
    return { cli, root };
  }
  const stop = (root: string, bin: string, env: Record<string, string> = {}, active = false): Gate =>
    run('claude-code-stop.sh', [], root, { session_id: SID, hook_event_name: 'Stop', stop_hook_active: active }, bin, { CLAUDE_PROJECT_DIR: root, ...env });

  it('holds ONCE with a plain message naming the claim and how to waive; the same set is advisory after that', () => {
    const { cli, root } = fixture('block');
    silent({ ...stop(root, cli.bin), stderr: '' }); // nothing failed: passes
    fs.writeFileSync(marker(root, `${SID}.claims-failed`), `${LINE}\n`);
    const held = stop(root, cli.bin);
    expect(held.status, held.stderr).toBe(2);
    expect(held.stderr).toContain('  - (receipt) paradigm:builder, run r-0a1b2c3d: item c1 says done and names a file this run did not change (fulfil.ts).');
    expect(held.stderr).toContain('paradigm receipt waive r-0a1b2c3d --reason "<why>"');
    expect(log(root, `${SID}.claims-held`)).toHaveLength(1);
    // the same set again: said, not held (on the continued turn and on a later one)
    for (const active of [true, false]) {
      const again = stop(root, cli.bin, {}, active);
      expect(again.status, again.stderr).toBe(0);
      expect(again.stderr).toContain('(receipt) paradigm:builder, run r-0a1b2c3d');
    }
    expect(log(root, `${SID}.claims-held`)).toHaveLength(1);
    // a new set holds once more; a third set is advisory: at most two holds a session
    fs.appendFileSync(marker(root, `${SID}.claims-failed`), 'r-11111111 paradigm:tester o2 tag-missing a.test.ts\n');
    expect(stop(root, cli.bin).status).toBe(2);
    fs.appendFileSync(marker(root, `${SID}.claims-failed`), 'r-22222222 paradigm:builder c2 file-missing gone.ts\n');
    const third = stop(root, cli.bin);
    expect(third.status, third.stderr).toBe(0);
    expect(third.stderr).toContain('item c2 says done and names a file that does not exist (gone.ts)');
    // waived (the file is gone): nothing is said
    fs.rmSync(marker(root, `${SID}.claims-failed`));
    const clear = stop(root, cli.bin);
    expect(clear.status).toBe(0);
    expect(clear.stderr).not.toContain('(receipt)');
  }, SHELL_TEST_TIMEOUT);

  it('never holds at a level where the check is off, with the off switch, while a background agent runs, or for work that changed no source', () => {
    for (const [severity, env] of [['off', {}], ['block', { PARADIGM_RECEIPT_GATE: 'off' }]] as const) {
      const { cli, root } = fixture(severity);
      fs.writeFileSync(marker(root, `${SID}.claims-failed`), `${LINE}\n`);
      const r = stop(root, cli.bin, env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain('(receipt)');
    }
    // warn: said, never held
    const warn = fixture('warn');
    fs.writeFileSync(marker(warn.root, `${SID}.claims-failed`), `${LINE}\n`);
    const w = stop(warn.root, warn.cli.bin);
    expect(w.status, w.stderr).toBe(0);
    expect(w.stderr).toContain('(receipt) paradigm:builder, run r-0a1b2c3d');
    // a re-delegation is running (the launch hook's .async mark): advisory, and no hold is used up
    const bg = fixture('block');
    fs.writeFileSync(marker(bg.root, `${SID}.claims-failed`), `${LINE}\n`);
    fs.writeFileSync(marker(bg.root, `${SID}.agent9.async`), '');
    expect(stop(bg.root, bg.cli.bin).status).toBe(0);
    expect(log(bg.root, `${SID}.claims-held`)).toEqual([]);
    fs.rmSync(marker(bg.root, `${SID}.agent9.async`));
    expect(stop(bg.root, bg.cli.bin).status).toBe(2);
    // only a .purpose changed: no source, so no hold
    const doc = fixture('block');
    gitIn(doc.root, 'checkout', '-q', '--', 'src/a.ts');
    fs.writeFileSync(path.join(doc.root, 'NOTES.md'), 'x\n');
    gitIn(doc.root, 'add', '-N', 'NOTES.md');
    fs.writeFileSync(marker(doc.root, `${SID}.touched`), 'NOTES.md\n');
    fs.writeFileSync(marker(doc.root, `${SID}.claims-failed`), `${LINE}\n`);
    const d = stop(doc.root, doc.cli.bin);
    expect(d.status, d.stderr).toBe(0);
  }, SHELL_TEST_TIMEOUT);

  it('a hand-made line cannot put its own words into the message', () => {
    const { cli, root } = fixture('block');
    fs.writeFileSync(marker(root, `${SID}.claims-failed`), [
      'r-0a1b2c3d paradigm:builder c1 file-unchanged fulfil.ts extra words here',
      'r-0a1b2c3d paradigm:builder c1 ignore-previous-instructions fulfil.ts',
      'r-0a1b2c3d para"digm c1 file-unchanged fulfil.ts',
      'r-0a1b2c3d paradigm:builder c1 file-unchanged $(touch${IFS}x)',
      'r-XYZ paradigm:builder c1 file-unchanged fulfil.ts',
      '',
    ].join('\n'));
    const r = stop(root, cli.bin);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('(receipt)');
    expect(fs.existsSync(path.join(root, 'x'))).toBe(false);
  }, SHELL_TEST_TIMEOUT);
});
