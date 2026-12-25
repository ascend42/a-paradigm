// @keeps 9.0.2 hook fixes, run through the real scripts; their obligations are not declared in hooks/.purpose
/**
 * The 9.0.2 hook fixes, through the real scripts (each test runs the hook file).
 *
 *   1  TaskStop removes a stopped background agent's <agent>.async mark
 *   2  a background agent's own tool calls refresh its mark (postwrite, Bash, edit, read)
 *   3  the team reminder is silent while a background agent of the session runs
 *   4  files only delegated agents wrote are left out of the orchestration magnitude
 *   5  every typed launch is recorded (once), and a start binds only one launch and one brief
 *   6  an ambiguous start spends every waiting brief, and prints no "expired" line
 *   7  the bash baseline lists a dirty .purpose as a plain line, and the shell channel never counts it as source
 *   8  an installed Paradigm hook script is not source; a user's own hook script is
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, WIN, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { buildStartBrief, boundStartRun, startBlockFile, START_STASH_SECONDS } from '../../paradigm-mcp/src/utils/brief-start.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const minutesAgo = (m: number): Date => new Date(Date.now() - m * 60 * 1000);

/** A session file by its pre-9.0 name, in the machine home (#session-state). */
const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
/** The session's folder in the machine home. */
const sessionDir = (root: string): string => path.dirname(marker(root, `${SID}.x`));
const log = (root: string, name: string): string[] => (fs.existsSync(marker(root, name)) ? fs.readFileSync(marker(root, name), 'utf8').trim().split('\n') : []);
/** What SessionStart records: where this root's judging state lives. */
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));

function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** A `paradigm` that answers the few CLI calls the hooks make. */
function stub(enforcement: Record<string, string> = {}): string {
  const bin = tempDir('paradigm-902-bin-');
  const state = tempDir('paradigm-902-state-');
  dirs.push(bin, state);
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(state)}case "$1" in
  enforcement) echo '${JSON.stringify(enforcement)}' ;;
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  return bin;
}

function run(script: string, args: string[], root: string, input: object, bin: string, env: Record<string, string> = {}): Out {
  const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script)), ...args], {
    input: JSON.stringify({ cwd: root, ...input }),
    cwd: root,
    env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root), PARADIGM_HOOK_MONITOR_OFF: '1', ...env },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A project with a config, a covered source folder and the static index (the start brief reads it). */
async function project(): Promise<string> {
  resetLearningStoreCaches();
  const root = tempDir('paradigm-902-');
  dirs.push(root);
  write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902\n');
  write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n    traps:\n      - "Every row goes through the one writer."\n');
  write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
  await rebuildStaticFiles(root);
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  known(root);
  return root;
}

/** An agent's <agent>.async mark, as the delegation hook leaves it at launch. */
function asyncMark(root: string, agent: string, when: Date): string {
  const f = marker(root, `${SID}.${agent}.async`);
  fs.writeFileSync(f, '');
  fs.utimesSync(f, when, when);
  return f;
}

// --- 1. TaskStop -----------------------------------------------------------

describe.skipIf(WIN)('9.0.2 item 1: TaskStop removes a stopped background agent\'s mark', () => {
  const taskStop = (root: string, taskId: unknown, taskType: string = 'local_agent'): object => ({
    session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'TaskStop',
    tool_input: { task_id: taskId }, tool_response: { task_type: taskType },
  });

  it('a background agent stopped with TaskStop: its mark is removed, and the hook prints nothing', async () => {
    const root = await project();
    const bin = stub();
    const mark = asyncMark(root, 'ag-stop', minutesAgo(1));
    const r = run('claude-code-taskstop.sh', [], root, taskStop(root, 'ag-stop'), bin);
    expect([r.status, r.stdout, r.stderr]).toEqual([0, '', '']);
    expect(fs.existsSync(mark)).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('an id that is not one safe token names no file: a traversal id leaves the file beside the session folder alone', async () => {
    const root = await project();
    const bin = stub();
    const victim = path.join(path.dirname(sessionDir(root)), 'victim.async');
    fs.writeFileSync(victim, '');
    const r = run('claude-code-taskstop.sh', [], root, taskStop(root, '../victim'), bin);
    expect([r.status, r.stdout, r.stderr]).toEqual([0, '', '']);
    expect(fs.existsSync(victim)).toBe(true);
    const bad = run('claude-code-taskstop.sh', [], root, taskStop(root, 'ag/stop'), bin);
    expect(bad.status).toBe(0);
  }, SHELL_TEST_TIMEOUT);

  it('a stopped task that is not a background agent (task type other than local_agent) keeps its mark', async () => {
    const root = await project();
    const bin = stub();
    const mark = asyncMark(root, 'ag-shell', minutesAgo(1));
    run('claude-code-taskstop.sh', [], root, taskStop(root, 'ag-shell', 'local_bash'), bin);
    expect(fs.existsSync(mark)).toBe(true);
  }, SHELL_TEST_TIMEOUT);

  it('a symbolic link named as the mark is refused: the link and its target are both left in place', async () => {
    const root = await project();
    const bin = stub();
    const target = path.join(sessionDir(root), 'real-target.txt');
    fs.writeFileSync(target, 'keep\n');
    const link = path.join(sessionDir(root), 'ag-link.async');
    fs.symlinkSync(target, link);
    run('claude-code-taskstop.sh', [], root, taskStop(root, 'ag-link'), bin);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).toBe('keep\n');
  }, SHELL_TEST_TIMEOUT);
});

// --- 2. a live agent's own calls refresh its mark ---------------------------

describe.skipIf(WIN)('9.0.2 item 2: a background agent\'s own tool calls keep its mark fresh', () => {
  const FORTY_MIN = () => minutesAgo(40);
  const ageMs = (f: string): number => Date.now() - fs.statSync(f).mtimeMs;

  it('an edit by the agent refreshes its 40-minute-old mark (postwrite channel)', async () => {
    const root = await project();
    const bin = stub();
    const mark = asyncMark(root, 'ag-long', FORTY_MIN());
    const r = run('claude-code-postwrite.sh', [], root, {
      session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: 'src/log/record.ts' }, agent_id: 'ag-long',
    }, bin);
    expect(r.status, r.stderr).toBe(0);
    expect(ageMs(mark)).toBeLessThan(60 * 1000);
    expect(fs.readFileSync(path.join(sessionDir(root), 'touched-agent.ag-long'), 'utf8')).toBe('src/log/record.ts\n');
  }, SHELL_TEST_TIMEOUT);

  it('a read by the agent refreshes its mark (read channel, builtins only)', async () => {
    const root = await project();
    const bin = stub();
    const mark = asyncMark(root, 'ag-read', FORTY_MIN());
    const r = run('claude-code-team-gate.sh', [], root, {
      session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'Read',
      tool_input: { file_path: 'src/log/record.ts' }, agent_id: 'ag-read',
    }, bin);
    expect(r.status, r.stderr).toBe(0);
    expect(ageMs(mark)).toBeLessThan(60 * 1000);
  }, SHELL_TEST_TIMEOUT);

  it('a mark is only ever refreshed, never created, and a symbolic link is not written through', async () => {
    const root = await project();
    const bin = stub();
    run('claude-code-postwrite.sh', [], root, {
      session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: 'src/log/record.ts' }, agent_id: 'ag-none',
    }, bin);
    expect(fs.existsSync(path.join(sessionDir(root), 'ag-none.async'))).toBe(false);
    const target = path.join(sessionDir(root), 'link-target');
    fs.writeFileSync(target, '');
    fs.utimesSync(target, minutesAgo(40), minutesAgo(40));
    fs.symlinkSync(target, path.join(sessionDir(root), 'ag-sym.async'));
    run('claude-code-postwrite.sh', [], root, {
      session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: 'src/log/record.ts' }, agent_id: 'ag-sym',
    }, bin);
    expect(ageMs(target)).toBeGreaterThan(30 * 60 * 1000);
  }, SHELL_TEST_TIMEOUT);
});

// --- 3. the team reminder ---------------------------------------------------

describe.skipIf(WIN)('9.0.2 item 3: the team reminder is silent while a background agent runs', () => {
  it('a main thread with no delegation gets the reminder; with a fresh agent mark it does not', async () => {
    const root = await project();
    const bin = stub();
    const edit = { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'src/log/record.ts' } };
    const control = run('claude-code-team-gate.sh', [], root, edit, bin);
    expect(control.stdout).toContain('has not delegated');

    const busy = await project();
    asyncMark(busy, 'ag-run', minutesAgo(10));
    const quiet = run('claude-code-team-gate.sh', [], busy, edit, bin);
    expect(quiet.stdout).not.toContain('has not delegated');
  }, SHELL_TEST_TIMEOUT);
});

// --- 4. delegated-only files and the orchestration magnitude -----------------

describe.skipIf(WIN)('9.0.2 item 4: files only delegated agents wrote stay out of the orchestration magnitude', () => {
  /** A repository with three modified source files and a .purpose for their folder, judged by the Stop hook. */
  function stopFixture(files: string[]): { root: string; bin: string; sdir: string } {
    const root = tempDir('paradigm-902-stop-');
    const bin = tempDir('paradigm-902-stop-bin-');
    dirs.push(root, bin);
    const stateDir = path.join(bin, 'machine', 'stub', 'events');
    fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(stateDir)}case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
    fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
    fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
    recordStateDir(childHome(root), root, stateDir);
    const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
    fs.writeFileSync(path.join(root, 'README.md'), 'a\n');
    for (const f of files) write(root, f, 'export const x = 1;\n');
    write(root, 'src/.purpose', 'name: src\ndescription: fixture source\ncomponents:\n  - id: fixture-src\n    description: fixture\n    file: a.ts\n');
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'init');
    for (const f of files) write(root, f, 'export const x = 2;\n');
    write(root, 'src/.purpose', 'name: src\ndescription: fixture source, updated\ncomponents:\n  - id: fixture-src\n    description: fixture\n    file: a.ts\n');
    const sdir = path.join(stateDir, 'sessions', SID);
    fs.mkdirSync(sdir, { recursive: true });
    fs.writeFileSync(path.join(sdir, 'touched'), [...files, 'src/.purpose'].join('\n') + '\n');
    return { root, bin, sdir };
  }
  const stopRun = (fx: { root: string; bin: string }): Out => {
    const r = spawnSync('sh', [path.join(SCRIPTS, 'claude-code-stop.sh')], {
      input: JSON.stringify({ cwd: fx.root, hook_event_name: 'Stop', stop_hook_active: false, session_id: SID }),
      cwd: fx.root,
      env: { PATH: `${fx.bin}:/usr/bin:/bin`, HOME: childHome(fx.root), PARADIGM_LEARNING_HOME: fx.bin },
      encoding: 'utf8',
    });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr };
  };
  const THREE = ['src/a.ts', 'src/b.ts', 'src/c.ts'];

  it('three files only a delegated agent wrote do not reach the orchestration magnitude; the same files the main thread also wrote do', () => {
    const fx = stopFixture(THREE);
    fs.writeFileSync(path.join(fx.sdir, 'touched-agent.ag-one'), THREE.join('\n') + '\n');
    const delegated = stopRun(fx);
    expect(delegated.stderr).not.toContain('without team orchestration');

    fs.writeFileSync(path.join(fx.sdir, 'touched-main'), THREE.join('\n') + '\n');
    const mixed = stopRun(fx);
    expect(mixed.stderr).toContain('without team orchestration');
  }, SHELL_TEST_TIMEOUT);

  it('a shell-written file counts as the main thread\'s, even when the agent also listed it', () => {
    const fx = stopFixture(THREE);
    fs.writeFileSync(path.join(fx.sdir, 'touched-agent.ag-one'), THREE.join('\n') + '\n');
    fs.writeFileSync(path.join(fx.sdir, 'bash-seen'), THREE.join('\n') + '\n');
    expect(stopRun(fx).stderr).toContain('without team orchestration');
  }, SHELL_TEST_TIMEOUT);

  it('a delegated-only file is still judged: the Stop hook names it when no .purpose covers its folder', () => {
    const fx = stopFixture(['lib/x.ts']);
    fs.writeFileSync(path.join(fx.sdir, 'touched-agent.ag-one'), 'lib/x.ts\n');
    const r = stopRun(fx);
    // the exact Check 2 line for the folder: a delegated-only file is still judged for coverage (9.0.2, R7)
    expect(r.stderr).toMatch(/no \.purpose documents them:\n\s+lib\n/);
  }, SHELL_TEST_TIMEOUT);
});

// --- 5 and 6. typed launches and the start binding ---------------------------

describe.skipIf(WIN)('9.0.2 items 5 and 6: every typed launch is recorded, and a start binds one launch and one brief', () => {
  const SIDL = 'p902-launch';
  const launchInput = (root: string, prompt: string, type = 'paradigm:builder', id = `toolu_${Math.random().toString(36).slice(2, 12)}`): Record<string, unknown> => ({
    session_id: SIDL, transcript_path: '/t.jsonl', cwd: root, permission_mode: 'default', hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: { description: 'do it', prompt, subagent_type: type, run_in_background: false }, tool_use_id: id,
  });
  /** The PreToolUse Agent hook (it writes the launch row), then the brief the CLI prepares for it. */
  const launchAgent = (root: string, bin: string, input: Record<string, unknown>) => {
    run('claude-code-team-gate.sh', [], root, input, bin);
    return buildStartBrief(root, input);
  };
  const started = (root: string, bin: string, agentId: string, agentType = 'paradigm:builder'): Out =>
    run('claude-code-team-gate.sh', ['notes'], root, { session_id: SIDL, transcript_path: '/t.jsonl', hook_event_name: 'SubagentStart', agent_id: agentId, agent_type: agentType }, bin);
  const launchesFile = (root: string): string => marker(root, `${SIDL}.launches`);
  const logOf = (root: string, name: string): string[] => (fs.existsSync(marker(root, name)) ? fs.readFileSync(marker(root, name), 'utf8').trim().split('\n') : []);
  const PROMPT = 'Record flags in src/log/record.ts';

  it('a launch is recorded once, though the project hook and the plugin hook both run for it', async () => {
    const root = await project();
    const bin = stub();
    const input = launchInput(root, 'Say hello', 'paradigm:builder', 'toolu_same');
    run('claude-code-team-gate.sh', [], root, input, bin);
    run('claude-code-team-gate.sh', [], root, input, bin);
    const rows = logOf(root, `${SIDL}.launches`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^toolu_same paradigm:builder \d+$/);
  }, SHELL_TEST_TIMEOUT);

  it('an unbriefed launch that starts before a briefed launch of the same type does not take its brief, and the brief is spent', async () => {
    const root = await project();
    const bin = stub();
    const unbriefed = launchInput(root, 'Which instruction files were you given?');
    run('claude-code-team-gate.sh', [], root, unbriefed, bin);
    const briefed = launchAgent(root, bin, launchInput(root, PROMPT))!;
    expect(briefed.run).toMatch(/^r-[0-9a-f]{8}$/);

    const first = started(root, bin, 'ag-unbriefed');
    expect([first.status, first.stdout]).toEqual([0, '']);
    expect(boundStartRun(root, SIDL, 'ag-unbriefed', 'paradigm:builder')).toBeNull();
    expect(logOf(root, `${SIDL}.start-bound`)).toEqual([`${briefed.run} - paradigm:builder`]);
    expect(fs.readFileSync(startBlockFile(root, SIDL, briefed.run), 'utf8')).toBe('');

    const second = started(root, bin, 'ag-briefed');
    expect(second.stdout).toBe('');
    expect(boundStartRun(root, SIDL, 'ag-briefed', 'paradigm:builder')).toBeNull();
  }, SHELL_TEST_TIMEOUT);

  it('three launches of one type, the last unbriefed: the last agent does not take a brief left over from the others', async () => {
    const root = await project();
    const bin = stub();
    const a = launchAgent(root, bin, launchInput(root, PROMPT))!;
    const b = launchAgent(root, bin, launchInput(root, 'Change src/log/record.ts again'))!;
    run('claude-code-team-gate.sh', [], root, launchInput(root, 'Which files did you read?'), bin);

    expect(started(root, bin, 'ag-1').stdout).toBe('');
    expect(started(root, bin, 'ag-2').stdout).toBe('');
    expect(started(root, bin, 'ag-3').stdout).toBe('');
    for (const id of ['ag-1', 'ag-2', 'ag-3']) expect(boundStartRun(root, SIDL, id, 'paradigm:builder')).toBeNull();
    expect(logOf(root, `${SIDL}.start-bound`)).toEqual([`${a.run} - paradigm:builder`, `${b.run} - paradigm:builder`]);
    expect(fs.readFileSync(startBlockFile(root, SIDL, a.run), 'utf8')).toBe('');
    expect(fs.readFileSync(startBlockFile(root, SIDL, b.run), 'utf8')).toBe('');
  }, SHELL_TEST_TIMEOUT);

  it('a launch that never starts counts for 20 seconds only: an old row does not make a fresh, briefed start ambiguous', async () => {
    const root = await project();
    const bin = stub();
    // the row the hook wrote for a launch that never started (its prompt was denied): 60 seconds old
    fs.appendFileSync(launchesFile(root), `toolu_dead paradigm:builder ${Math.floor(Date.now() / 1000) - 60}\n`);
    const brief = launchAgent(root, bin, launchInput(root, PROMPT))!;
    expect(started(root, bin, 'ag-live').stdout).toContain(brief.run);
    expect(boundStartRun(root, SIDL, 'ag-live', 'paradigm:builder')).toBe(brief.run);
  }, SHELL_TEST_TIMEOUT);

  it('two waiting briefs of one type: the starting agent gets neither, both are spent, and no "expired" line is printed', async () => {
    const root = await project();
    const bin = stub();
    const a = launchAgent(root, bin, launchInput(root, 'Change src/log/record.ts (a)'))!;
    const b = launchAgent(root, bin, launchInput(root, 'Change src/log/record.ts (b)'))!;
    expect(started(root, bin, 'ag-one').stdout).toBe('');
    expect(boundStartRun(root, SIDL, 'ag-one', 'paradigm:builder')).toBeNull();
    expect(logOf(root, `${SIDL}.start-bound`)).toEqual([`${a.run} - paradigm:builder`, `${b.run} - paradigm:builder`]);
    expect(logOf(root, `${SIDL}.pending`).filter((l) => l.includes('expired'))).toEqual([]);
    expect(fs.readFileSync(startBlockFile(root, SIDL, a.run), 'utf8')).toBe('');
    expect(started(root, bin, 'ag-two').stdout).toBe('');
    expect(logOf(root, `${SIDL}.start-bound`)).toHaveLength(2);
  }, SHELL_TEST_TIMEOUT);

  it('a brief older than the window is still expired once, and a stale brief is not counted as a waiting one', async () => {
    const root = await project();
    const bin = stub();
    const old = buildStartBrief(root, launchInput(root, PROMPT), { now: new Date(Date.now() - (START_STASH_SECONDS + 60) * 1000) })!;
    expect(started(root, bin, 'ag-late').stdout).toBe('');
    expect(logOf(root, `${SIDL}.start-bound`)).toEqual([`${old.run} - paradigm:builder`]);
    expect(logOf(root, `${SIDL}.pending`).filter((l) => l.includes('expired'))).toHaveLength(1);
  }, SHELL_TEST_TIMEOUT);
});

// --- 7. the bash baseline and the shell channel -------------------------------

describe.skipIf(WIN)('9.0.2 item 7: the bash baseline holds a dirty .purpose; the shell channel does not count it as source', () => {
  const gitIn = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });

  /** A repository with a committed source file and .purpose, then both edited (dirty before the baseline). */
  function dirtyRepo(): string {
    const root = tempDir('paradigm-902-bash-');
    dirs.push(root);
    write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902-bash\n');
    fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
    write(root, 'src/a.ts', 'export const a = 1;\n');
    write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents: {}\n');
    gitIn(root, 'init', '-q');
    gitIn(root, 'add', '-A');
    gitIn(root, 'commit', '-qm', 'init');
    write(root, 'src/a.ts', 'export const a = 2;\n');
    write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: dirty before the run.\n');
    known(root);
    return root;
  }
  const bashPre = (root: string, bin: string): Out => run('claude-code-precommit.sh', [], root, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }, bin);

  it('the saved baseline lists a dirty .purpose as a plain root-relative line, next to the dirty source file', () => {
    const root = dirtyRepo();
    const bin = stub();
    expect(bashPre(root, bin).status).toBe(0);
    const baseline = fs.readFileSync(marker(root, `${SID}.bash-baseline`), 'utf8').split('\n');
    expect(baseline).toContain('src/a.ts');
    expect(baseline).toContain('src/log/.purpose');
    expect(baseline.some((l) => l.startsWith('P ') || l.startsWith('N '))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('a .purpose changed by a shell command is never attributed to the shell channel as source; a new source file is', () => {
    const root = dirtyRepo();
    const bin = stub();
    bashPre(root, bin);
    write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: changed again by the shell.\n');
    write(root, 'src/new.ts', 'export const n = 1;\n');
    run('claude-code-team-gate.sh', [], root, { session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'echo x' }, tool_response: { stdout: '' } }, bin);
    const seen = log(root, `${SID}.bash-seen`);
    expect(seen).not.toContain('src/log/.purpose');
    expect(seen).toContain('src/new.ts');
  }, SHELL_TEST_TIMEOUT);
});

// --- 8. installed hook scripts are not source ---------------------------------

describe.skipIf(WIN)('9.0.2 item 8: an installed Paradigm hook script is not source; a user\'s own hook script is', () => {
  it('_pm_is_installed_hook: the installed names match, a user script and a nested folder do not', () => {
    const root = tempDir('paradigm-902-ih-');
    dirs.push(root);
    const common = path.join(SCRIPTS, 'paradigm-common.sh');
    const cases: Array<[string, boolean]> = [
      ['.claude/hooks/paradigm-stop.sh', true],
      ['.cursor/hooks/paradigm-stop.sh', true],
      ['packages/app/.claude/hooks/paradigm-stop.sh', true],
      ['.claude/hooks/my-guard.sh', false],
      // the premise rule (work-map.ts: paradigm-[^/]+$) reads the name after the dash, so a bare dash is a user's name
      ['.claude/hooks/paradigm-.sh', true],
      ['.claude/hooks/paradigm-', false],
      ['.claude/hooks/paradigm-x/inner.sh', false],
      ['scripts/paradigm-stop.sh', false],
    ];
    for (const [file, installed] of cases) {
      const r = spawnSync(SH, ['-c', `SCRIPT_DIR="${shellPath(path.dirname(common))}"; cd "${shellPath(root)}"; MODIFIED=""; . "${shellPath(common)}" >/dev/null 2>&1; if _pm_is_installed_hook "$F"; then echo yes; else echo no; fi`], {
        env: { ...baseEnv(), F: file, PATH: pathValue(SYS_PATH), HOME: childHome(root) }, encoding: 'utf8',
      });
      expect(r.stdout.trim(), file).toBe(installed ? 'yes' : 'no');
    }
  }, SHELL_TEST_TIMEOUT);

  it('at Stop, an installed script alone needs no .purpose; a user\'s own script in the same folder does, and the folder is named', () => {
    const stopWith = (files: Record<string, string>): string => {
      const root = tempDir('paradigm-902-hooks-');
      const bin = tempDir('paradigm-902-hooks-bin-');
      dirs.push(root, bin);
      const stateDir = path.join(bin, 'machine', 'stub', 'events');
      fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(stateDir)}case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
      fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
      fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
      recordStateDir(childHome(root), root, stateDir);
      const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
      write(root, 'README.md', 'a\n');
      git('init', '-q');
      git('add', '-A');
      git('commit', '-qm', 'init');
      for (const [rel, body] of Object.entries(files)) write(root, rel, body);
      const sdir = path.join(stateDir, 'sessions', SID);
      fs.mkdirSync(sdir, { recursive: true });
      fs.writeFileSync(path.join(sdir, 'touched'), Object.keys(files).join('\n') + '\n');
      const r = spawnSync('sh', [path.join(SCRIPTS, 'claude-code-stop.sh')], {
        input: JSON.stringify({ cwd: root, hook_event_name: 'Stop', stop_hook_active: false, session_id: SID }),
        cwd: root,
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: childHome(root), PARADIGM_LEARNING_HOME: bin },
        encoding: 'utf8',
      });
      return r.stderr;
    };
    // control: the installed script alone is not source, so no folder is asked for a .purpose
    const installedOnly = stopWith({ '.claude/hooks/paradigm-stop.sh': '#!/bin/sh\n# installed\n' });
    expect(installedOnly).not.toContain('no .purpose documents');
    // the user's script in that folder is source and its folder is named
    const withUser = stopWith({ '.claude/hooks/paradigm-stop.sh': '#!/bin/sh\n# installed\n', '.claude/hooks/my-guard.sh': '#!/bin/sh\n# user script\n' });
    expect(withUser).toContain('no .purpose documents');
    expect(withUser).toContain('.claude/hooks');
    expect(withUser).not.toContain('paradigm-stop.sh');
  }, SHELL_TEST_TIMEOUT);
});
