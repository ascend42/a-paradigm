// @keeps 9.0.2 breaker pass: event sequences through the real hooks that the other 902 files do not run; obligations are not declared
/**
 * Sequences that broke (or could break) the 9.0.2 hooks. Each runs the real
 * scripts in a temporary git project with a temporary HOME, in host order.
 *
 *   A  the main thread's shell changed a file BEFORE an agent wrote it (task-size score)
 *   B  a start brief reaches only its own agent: a start delivered twice, the 20 s edge, a half-written resume claim
 *   C  a resume in a project with no compiled brief index
 *   D  the Bash baseline and a .purpose under a non-ASCII folder
 *   E  a read-only session folder prints no shell error
 *   F  an agent in a linked worktree keeps its mark
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SHELL_TEST_TIMEOUT, childHome, learnPathStubLines, recordStateDir, tempDir } from '../src/test-shell-utils.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902-breaker';
const TYPE = 'paradigm:builder';
const RUN = 'r-00000001';
const GATE = 'claude-code-team-gate.sh';
const FILES = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'];
const now = (): number => Math.floor(Date.now() / 1000);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) {
    spawnSync('chmod', ['-R', 'u+rwx', d]);
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
  }
});

interface Out { status: number | null; stdout: string; stderr: string }
type Env = Record<string, string>;

/** A committed git project, its machine home and a stub CLI. */
function project() {
  const root = tempDir('paradigm-902-breaker-');
  const bin = tempDir('paradigm-902-breaker-bin-');
  dirs.push(root, bin, childHome(root));
  const machine = path.join(bin, 'machine', 'stub', 'events');
  const session = path.join(machine, 'sessions', SID);
  fs.mkdirSync(session, { recursive: true });
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(machine)}case "$1" in
  enforcement) echo '{}' ;;
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  recordStateDir(childHome(root), root, machine);
  const write = (rel: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: p902-breaker\n');
  write('src/.purpose', 'version: "2.0"\ncomponents: {}\n');
  for (const f of FILES) write(f, 'export const x = 1;\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'init');

  const hook = (script: string, args: string[], input: object, env: Env = {}, cwd = root): Out => {
    const r = spawnSync('/bin/sh', [path.join(SCRIPTS, script), ...args], {
      input: JSON.stringify({ session_id: SID, cwd, ...input }),
      cwd,
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: childHome(root), PARADIGM_HOOK_MONITOR_OFF: '1', ...env },
      encoding: 'utf8',
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const who = (agent: string | null): object => (agent ? { agent_id: agent, agent_type: TYPE } : {});
  const state = (name: string): string => path.join(session, name);
  const read = (name: string): string => (fs.existsSync(state(name)) ? fs.readFileSync(state(name), 'utf8') : '');
  let n = 0;
  return {
    root, bin, session, git, write, hook, who, state, read,
    /** The compiled index header: what makes the SubagentStart channel run. */
    index(): void {
      fs.mkdirSync(path.join(machine, 'brief', 'f'), { recursive: true });
      const lookup = path.join(childHome(root), '.paradigm', 'state-at' + root, '.paradigm-state');
      const real = fs.existsSync(lookup) ? fs.readFileSync(lookup, 'utf8').split('\n')[3].replace(/^real /, '') : fs.realpathSync(root);
      fs.writeFileSync(path.join(machine, 'brief', 'index'), `paradigm-brief-index 1\nroot ${real}\n`);
    },
    /** One shell command: PreToolUse, the command itself, PostToolUse. */
    bash(agent: string | null, command: string, env: Env = {}, cwd = root): Out {
      const call = { tool_name: 'Bash', tool_input: { command }, tool_use_id: `toolu_b${n++}`, ...who(agent) };
      hook('claude-code-precommit.sh', [], { hook_event_name: 'PreToolUse', ...call }, env, cwd);
      spawnSync('/bin/sh', ['-c', `sleep 0.02; ${command}`], { cwd });
      return hook(GATE, [], { hook_event_name: 'PostToolUse', ...call, tool_response: { stdout: '' } }, env, cwd);
    },
    edit(agent: string | null, rel: string, env: Env = {}): Out[] {
      const call = { tool_name: 'Write', tool_input: { file_path: path.join(root, rel), content: 'x' }, tool_use_id: `toolu_w${n++}`, ...who(agent) };
      const pre = hook(GATE, [], { hook_event_name: 'PreToolUse', ...call }, env);
      write(rel, `export const x = 'agent ${n}';\n`);
      return [pre, hook('claude-code-postwrite.sh', [], { hook_event_name: 'PostToolUse', ...call }, env)];
    },
    launch: (id: string): Out => hook(GATE, ['start'], { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'd', prompt: 'p', subagent_type: TYPE } }),
    /** What `paradigm internal brief-start` stashes for a launch. */
    brief(at = now()): void {
      fs.writeFileSync(state(`start.${RUN}.block`), `start-block 1 ${at}\nBRIEF ${RUN}\n`);
      fs.appendFileSync(state('start-briefed'), `${RUN} ${TYPE} k\n`);
    },
    start: (agent: string): Out => hook(GATE, ['notes'], { hook_event_name: 'SubagentStart', ...who(agent) }),
    stop: (env: Env = {}): Out => hook('claude-code-stop.sh', [], { hook_event_name: 'Stop', stop_hook_active: false }, env),
  };
}

describe.skipIf(process.platform === 'win32')('A: a file the main thread\'s shell changed first, and an agent wrote after, counts in the task size', () => {
  it('control: the agent writes first, the main shell changes the files after: they count', () => {
    const p = project();
    for (const f of FILES) p.edit('ag1', f);
    p.bash(null, `for f in ${FILES.join(' ')}; do echo '//m' >> $f; done`);
    expect(p.stop().stderr).toContain('Magnitude 4');
  }, SHELL_TEST_TIMEOUT);

  for (const [label, env] of [['push off', { PARADIGM_LEDGER_PUSH: 'off' }], ['push on, already spent', {}]] as Array<[string, Env]>) {
    it(`${label}: the main shell changes the files first, an agent writes them after: they count`, () => {
      const p = project();
      p.bash(null, 'echo "//1" > src/spend.ts', env); // spends the session's one push when it is on
      for (const f of FILES) p.bash(null, `echo '//m' >> ${f}`, env);
      for (const f of FILES) p.edit('ag1', f, env);
      expect(p.stop(env).stderr).toContain('Magnitude 4');
    }, SHELL_TEST_TIMEOUT);
  }
});

describe.skipIf(process.platform === 'win32')('B: a start brief reaches only the agent it was made for', () => {
  it('one start delivered twice takes one launch, so a later unbriefed agent does not get the brief of a third launch', () => {
    const p = project();
    p.index();
    p.launch('L1');
    p.launch('L2');
    p.start('a1');
    p.start('a1'); // the plugin's copy of the same event
    p.launch('L3');
    p.brief(); // made for L3
    expect(p.start('a2').stdout).toBe(''); // a2 is L2's agent
    expect(p.read('launches-taken').trim().split('\n')).toHaveLength(2);
  }, SHELL_TEST_TIMEOUT);

  it('a denied launch that has just left the 20 s window does not leave its younger brief to the next agent', () => {
    const p = project();
    p.index();
    // The launch row is written before the CLI stashes the brief: here 21 s and 18 s ago.
    fs.writeFileSync(p.state('launches'), `L1 ${TYPE} ${now() - 21}\n`);
    p.brief(now() - 18);
    p.launch('L2'); // no brief was made for this one
    expect(p.start('a2').stdout).toBe('');
  }, SHELL_TEST_TIMEOUT);

  it('the second copy of a resume, reading the claim while the first rewrites it, takes no brief', () => {
    const p = project();
    p.index();
    p.launch('L2');
    p.brief(); // made for L2, which has not started
    fs.writeFileSync(p.state('a1.receipt'), 'parsed r-00000002 0 true\n');
    fs.writeFileSync(p.state('started.a1'), ''); // truncated by the first copy, not yet written
    expect(p.start('a1').stdout).toBe('');
    expect(p.read('start-bound')).toBe('');
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32')('C: a resume with no compiled brief index', () => {
  it('the old receipt state is cleared, as it is with an index', () => {
    for (const withIndex of [true, false]) {
      const p = project();
      if (withIndex) p.index();
      fs.writeFileSync(p.state('started.a1'), `first ${now() - 100}\n`);
      fs.writeFileSync(p.state('a1.receipt'), 'parsed r-00000002 0 true\n');
      p.start('a1');
      expect([withIndex, fs.existsSync(p.state('a1.receipt'))]).toEqual([withIndex, false]);
    }
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32')('D: the Bash baseline', () => {
  it('lists a dirty .purpose under a folder with a space and under one with a non-ASCII name', () => {
    const p = project();
    p.write('my lib/.purpose', 'version: "2.0"\n');
    p.write('src/caf\u00e9/.purpose', 'version: "2.0"\n');
    p.bash('ag1', 'true');
    const lines = p.read('ag1.bash-baseline').normalize('NFC').split('\n');
    expect(lines).toContain('my lib/.purpose');
    expect(lines).toContain('src/caf\u00e9/.purpose');
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('E: a read-only session folder', () => {
  it('no hook on the write, start or stop path exits 1 or prints a shell error', () => {
    const p = project();
    p.index();
    fs.chmodSync(p.session, 0o555);
    const outs: Array<[string, Out]> = [];
    const [pre, post] = p.edit(null, 'src/a.ts');
    outs.push(['edit gate', pre], ['postwrite', post], ['bash gate', p.bash(null, 'true')], ['launch', p.launch('L1')], ['start', p.start('a1')], ['stop', p.stop()]);
    const bad = outs.filter(([, o]) => o.status === 1 || /Permission denied|No such file|cannot (create|open)/.test(o.stderr));
    expect(bad.map(([name, o]) => `${name}: exit ${o.status} ${o.stderr.trim().split('/').pop()}`)).toEqual([]);
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32')('F: an agent working in a linked worktree', () => {
  it('its Read and Bash refresh the mark kept for the project the session started in', () => {
    const p = project();
    const wt = path.join(p.root, '.claude', 'worktrees', 'w1');
    expect(p.git('worktree', 'add', '-q', wt, '-b', 'w1').status).toBe(0);
    const env = { CLAUDE_PROJECT_DIR: p.root };
    const mark = p.state('ag1.async');
    const age = (): void => { const t = new Date(Date.now() - 40 * 60 * 1000); fs.writeFileSync(mark, ''); fs.utimesSync(mark, t, t); };
    age();
    p.hook(GATE, ['read'], { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: path.join(wt, 'src/a.ts') }, ...p.who('ag1') }, env, wt);
    expect(Date.now() - fs.statSync(mark).mtimeMs).toBeLessThan(60_000);
    age();
    p.bash('ag1', 'true', env, wt);
    expect(Date.now() - fs.statSync(mark).mtimeMs).toBeLessThan(60_000);
  }, SHELL_TEST_TIMEOUT);
});
