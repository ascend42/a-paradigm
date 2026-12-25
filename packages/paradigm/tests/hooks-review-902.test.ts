// @keeps 9.0.2 review fixes through the real hooks: main-thread shell edits of agent files, installed hook scripts in Check 13, untyped launches, and an agent's own Bash and edit keep its mark
/**
 * Review fixes (9.0.2), each through the real hook scripts:
 *   R1  a main-thread shell edit of a file an agent wrote is the main thread's (touched-main)
 *   R2  installed Paradigm hook scripts score in no Check 13 signal; a user's own script does
 *   R3  a launch with no subagent_type is recorded as general-purpose and makes a start ambiguous
 *   R5  an agent's own Bash keeps its mark with the push off, and its edit refreshes it
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { buildStartBrief, boundStartRun, startBlockFile } from '../../paradigm-mcp/src/utils/brief-start.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902-review';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));
const lines = (f: string): string[] => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : []);
const minutesAgo = (m: number): Date => new Date(Date.now() - m * 60 * 1000);
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function stub(): string {
  const bin = tempDir('paradigm-902-review-bin-');
  const state = tempDir('paradigm-902-review-state-');
  dirs.push(bin, state);
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(state)}case "$1" in
  enforcement) echo '{}' ;;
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

async function project(): Promise<string> {
  resetLearningStoreCaches();
  const root = tempDir('paradigm-902-review-');
  dirs.push(root);
  write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902-review\n');
  write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n    traps:\n      - "Every row goes through the one writer."\n');
  write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
  write(root, 'src/a.ts', 'export const a = 1;\n');
  write(root, 'src/b.ts', 'export const b = 1;\n');
  await rebuildStaticFiles(root);
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  known(root);
  return root;
}

const bash = (agent: string | null, command: string, pretty = false, hook = 'PreToolUse'): Record<string, unknown> => ({
  session_id: SID, hook_event_name: hook, tool_name: 'Bash', ...(agent ? { agent_id: agent } : { tool_use_id: 'tu-r1' }), tool_input: { command },
  ...(hook === 'PostToolUse' ? { tool_response: { stdout: '' } } : {}),
});
const postwrite = (agent: string | null, file: string): Record<string, unknown> => ({
  session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write', ...(agent ? { agent_id: agent } : {}), tool_input: { file_path: file },
});

// --- R1 -----------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('R1: a main-thread shell edit of a file an agent wrote is the main thread\'s', () => {
  // The order is the real one: the agent's Write, the main thread's Bash starts (PreToolUse stamps bash-begin),
  // the main thread edits with the shell, then its PostToolUse Bash. The stamp is backdated so that the shell
  // edit is later than it, as a command that runs for a while would be.
  for (const env of [{}, { PARADIGM_LEDGER_PUSH: 'off' }]) {
    const label = env.PARADIGM_LEDGER_PUSH === 'off' ? 'push off' : 'push on';
    it(`${label}: the file the shell changed is in touched-main; the file it did not change is not`, async () => {
      const root = await project();
      const bin = stub();
      run('claude-code-postwrite.sh', [], root, postwrite('ag-w', 'src/a.ts'), bin);
      run('claude-code-postwrite.sh', [], root, postwrite('ag-w', 'src/b.ts'), bin);
      run('claude-code-precommit.sh', [], root, bash(null, 'sed -i "" "s/1/2/" src/a.ts'), bin, env);
      const stamp = marker(root, `${SID}.bash-begin.tu-r1`);
      // b.ts was written before the command began (its ctime is older than the stamp): the shell does not touch it
      fs.writeFileSync(path.join(root, 'src/a.ts'), 'export const a = 2;\n');
      const post = run('claude-code-team-gate.sh', [], root, bash(null, 'sed -i "" "s/1/2/" src/a.ts', false, 'PostToolUse'), bin, env);
      expect(post.stdout).toBe('');
      expect(lines(marker(root, `${SID}.touched-main`))).toEqual(['src/a.ts']);
      expect(lines(marker(root, `${SID}.touched-agent.ag-w`))).toEqual(['src/a.ts', 'src/b.ts']);
    }, SHELL_TEST_TIMEOUT);
  }

  it('no agent ledger: the main thread\'s Bash writes no touched-main line (no cost, nothing recorded)', async () => {
    const root = await project();
    const bin = stub();
    run('claude-code-precommit.sh', [], root, bash(null, 'ls'), bin);
    fs.writeFileSync(path.join(root, 'src/a.ts'), 'export const a = 3;\n');
    run('claude-code-team-gate.sh', [], root, bash(null, 'ls', false, 'PostToolUse'), bin);
    expect(fs.existsSync(marker(root, `${SID}.touched-main`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);
});

// --- R2 -----------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('R2: installed Paradigm hook scripts score in no Check 13 signal', () => {
  /** A repository with a committed README and the given hook files, judged by the Stop hook as the session's touched files. */
  function stopWith(files: Record<string, string>): string {
    const root = tempDir('paradigm-902-r2-');
    const bin = tempDir('paradigm-902-r2-bin-');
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
  }

  it('only installed hook scripts changed (names that would match gate and session): no orchestration magnitude', () => {
    const err = stopWith({
      '.claude/hooks/paradigm-team-gate.sh': '#!/bin/sh\n# installed\n',
      '.claude/hooks/paradigm-session-start.sh': '#!/bin/sh\n# installed\n',
      '.claude/hooks/paradigm-stop.sh': '#!/bin/sh\n# installed\n',
      '.cursor/hooks/paradigm-session-start.sh': '#!/bin/sh\n# installed\n',
    });
    expect(err).not.toContain('without team orchestration');
  }, SHELL_TEST_TIMEOUT);

  it('control: a user\'s own hook scripts with the same names score (security-adjacent, 2 points each)', () => {
    const err = stopWith({
      '.claude/hooks/my-gate.sh': '#!/bin/sh\n# user\n',
      '.claude/hooks/my-session.sh': '#!/bin/sh\n# user\n',
    });
    expect(err).toContain('without team orchestration');
  }, SHELL_TEST_TIMEOUT);
});

// --- R3 -----------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('R3: an untyped launch is recorded as general-purpose', () => {
  it('an untyped launch starting before a briefed general-purpose launch takes no brief', async () => {
    const root = await project();
    const bin = stub();
    const untyped = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_untyped',
      tool_input: { description: 'do it', prompt: 'Which files did you read?', run_in_background: false } };
    run('claude-code-team-gate.sh', [], root, untyped, bin);
    const typed = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_typed',
      tool_input: { description: 'do it', prompt: 'Record flags in src/log/record.ts', subagent_type: 'general-purpose', run_in_background: false } };
    run('claude-code-team-gate.sh', [], root, typed, bin);
    const brief = buildStartBrief(root, typed)!;
    expect(brief).not.toBeNull();
    const first = run('claude-code-team-gate.sh', ['notes'], root, { session_id: SID, transcript_path: '/t.jsonl', hook_event_name: 'SubagentStart', agent_id: 'ag-untyped', agent_type: 'general-purpose' }, bin);
    expect(first.stdout).toBe('');
    expect(boundStartRun(root, SID, 'ag-untyped', 'general-purpose')).toBeNull();
    expect(fs.readFileSync(startBlockFile(root, SID, brief.run), 'utf8')).toBe('');
    expect(lines(marker(root, `${SID}.start-bound`))).toEqual([`${brief.run} - general-purpose`]);
  }, SHELL_TEST_TIMEOUT);
});

// --- R5 -----------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('R5: an agent\'s own Bash and edit keep its mark fresh, whatever the push says', () => {
  const ageMs = (f: string): number => Date.now() - fs.statSync(f).mtimeMs;

  for (const env of [{ PARADIGM_LEDGER_PUSH: 'off' }, { PARADIGM_LEDGER_PUSH_MAX: '0' }]) {
    const label = JSON.stringify(env);
    it(`the Bash channel refreshes a 40-minute-old mark with ${label}`, async () => {
      const root = await project();
      const bin = stub();
      const mark = marker(root, `${SID}.ag-bash.async`);
      fs.writeFileSync(mark, '');
      fs.utimesSync(mark, minutesAgo(40), minutesAgo(40));
      run('claude-code-team-gate.sh', [], root, bash('ag-bash', 'ls', false, 'PostToolUse'), bin, env);
      expect(ageMs(mark)).toBeLessThan(60 * 1000);
    }, SHELL_TEST_TIMEOUT);
  }

  it('the edit channel refreshes a 40-minute-old mark (PreToolUse Write of the agent)', async () => {
    const root = await project();
    const bin = stub();
    const mark = marker(root, `${SID}.ag-edit.async`);
    fs.writeFileSync(mark, '');
    fs.utimesSync(mark, minutesAgo(40), minutesAgo(40));
    run('claude-code-team-gate.sh', [], root, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'Write', agent_id: 'ag-edit', tool_input: { file_path: 'src/a.ts' } }, bin);
    expect(ageMs(mark)).toBeLessThan(60 * 1000);
  }, SHELL_TEST_TIMEOUT);
});
