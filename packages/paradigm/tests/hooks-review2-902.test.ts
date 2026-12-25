// @keeps 9.0.2 second review: resume marks roster agents only; per-command main stamps; literal bracket paths; batched find; young malformed claims
/**
 * Second review fixes (9.0.2), through the real hooks:
 *   A  a resume writes the agent's mark only for a roster agent (SubagentStop clears it only for those)
 *   B  the main thread's Bash stamps itself per command (bash-begin.<tool_use_id>) and removes its own stamp
 *   C  a path with [ ] is taken literally; only a `..` path segment is refused
 *   D  the main-thread check runs one find per batch of paths, not one per path
 *   E  an empty or malformed start claim is a duplicate when young (by mtime), a resume when old
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { buildStartBrief, boundStartRun } from '../../paradigm-mcp/src/utils/brief-start.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902-review2';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));
const lines = (f: string): string[] => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : []);
const minutesAgo = (m: number): Date => new Date(Date.now() - m * 60 * 1000);
const secondsAgo = (s: number): Date => new Date(Date.now() - s * 1000);
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** A bin with the paradigm stub, and (optionally) a find that logs each call before running the system find. */
function stub(logFind = false): { bin: string; findLog: string } {
  const bin = tempDir('paradigm-902-r2-bin-');
  const state = tempDir('paradigm-902-r2-state-');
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
  const findLog = path.join(bin, 'find-calls.log');
  if (logFind) {
    fs.writeFileSync(path.join(bin, 'find'), `#!/bin/sh\necho "$*" >> "${findLog}"\nexec /usr/bin/find "$@"\n`);
    fs.chmodSync(path.join(bin, 'find'), 0o755);
  }
  return { bin, findLog };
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
  const root = tempDir('paradigm-902-r2-');
  dirs.push(root);
  write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902-r2\n');
  write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n    traps:\n      - "Every row goes through the one writer."\n');
  write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
  write(root, 'src/a.ts', 'export const a = 1;\n');
  write(root, 'src/b.ts', 'export const b = 1;\n');
  await rebuildStaticFiles(root);
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  fs.writeFileSync(marker(root, `${SID}.brief-ok`), '');
  known(root);
  return root;
}

const stampFile = (root: string, tuid: string): string => marker(root, `${SID}.bash-begin.${tuid}`);
const mainBash = (tuid: string, command: string, hook: 'PreToolUse' | 'PostToolUse'): Record<string, unknown> => ({
  session_id: SID, hook_event_name: hook, tool_name: 'Bash', tool_use_id: tuid, tool_input: { command },
  ...(hook === 'PostToolUse' ? { tool_response: { stdout: '' } } : {}),
});
const agentWrite = (agent: string, file: string): Record<string, unknown> => ({
  session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write', agent_id: agent, tool_input: { file_path: file },
});
const startOf = (root: string, agent: string, type = 'paradigm:builder'): Record<string, unknown> => ({
  session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: agent, agent_type: type,
});
const claimFile = (root: string, agent: string): string => marker(root, `${SID}.started.${agent}`);

// --- A ---------------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('A: a resume writes the mark for a roster agent only', () => {
  it('a resumed general-purpose agent (not a roster agent): no mark; its receipt state is still cleared', async () => {
    const root = await project();
    const { bin } = stub();
    fs.writeFileSync(claimFile(root, 'ag-gp'), `first ${Math.floor(Date.now() / 1000) - 120}\n`);
    fs.writeFileSync(marker(root, `${SID}.ag-gp.receipt`), 'parsed r-0c0c0c0c 0 hold -\n');
    run('claude-code-team-gate.sh', ['notes'], root, startOf(root, 'ag-gp', 'general-purpose'), bin);
    expect(fs.existsSync(marker(root, `${SID}.ag-gp.receipt`))).toBe(false);
    expect(fs.existsSync(marker(root, `${SID}.ag-gp.async`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);
});

// --- B ---------------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('B: the main thread stamps each command and removes its own stamp', () => {
  it('main starts a command, an agent starts one (no stamp for it), main changes an agent\'s file, main\'s PostToolUse records it and removes its stamp', async () => {
    const root = await project();
    const { bin } = stub();
    run('claude-code-precommit.sh', [], root, mainBash('tu-main1', 'sed -i "" s/1/2/ src/a.ts', 'PreToolUse'), bin);
    expect(fs.existsSync(stampFile(root, 'tu-main1'))).toBe(true);
    // an agent's command: no stamp of its own
    run('claude-code-precommit.sh', [], root, { ...mainBash('tu-agent1', 'ls', 'PreToolUse'), agent_id: 'ag-w' }, bin);
    expect(fs.existsSync(stampFile(root, 'tu-agent1'))).toBe(false);
    // the agent wrote a.ts earlier; main's command changes it after its stamp
    run('claude-code-postwrite.sh', [], root, agentWrite('ag-w', 'src/a.ts'), bin);
    fs.writeFileSync(path.join(root, 'src/a.ts'), 'export const a = 2;\n');
    run('claude-code-team-gate.sh', [], root, mainBash('tu-main1', 'sed -i "" s/1/2/ src/a.ts', 'PostToolUse'), bin);
    expect(lines(marker(root, `${SID}.touched-main`))).toEqual(['src/a.ts']);
    expect(fs.existsSync(stampFile(root, 'tu-main1'))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('two overlapping main commands each record their own edit, and each removes its own stamp', async () => {
    const root = await project();
    const { bin } = stub();
    run('claude-code-postwrite.sh', [], root, agentWrite('ag-w', 'src/a.ts'), bin);
    run('claude-code-postwrite.sh', [], root, agentWrite('ag-w', 'src/b.ts'), bin);
    run('claude-code-precommit.sh', [], root, mainBash('tu-x', 'cmd x', 'PreToolUse'), bin);
    run('claude-code-precommit.sh', [], root, mainBash('tu-y', 'cmd y', 'PreToolUse'), bin);
    fs.utimesSync(path.join(root, 'src/a.ts'), minutesAgo(7), minutesAgo(7));
    fs.utimesSync(path.join(root, 'src/b.ts'), minutesAgo(2), minutesAgo(2));
    run('claude-code-team-gate.sh', [], root, mainBash('tu-x', 'cmd x', 'PostToolUse'), bin);
    run('claude-code-team-gate.sh', [], root, mainBash('tu-y', 'cmd y', 'PostToolUse'), bin);
    expect(lines(marker(root, `${SID}.touched-main`)).sort()).toEqual(['src/a.ts', 'src/b.ts']);
    expect(fs.existsSync(stampFile(root, 'tu-x'))).toBe(false);
    expect(fs.existsSync(stampFile(root, 'tu-y'))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('an old stamp whose PostToolUse never came is swept by the next main command', async () => {
    const root = await project();
    const { bin } = stub();
    const orphan = stampFile(root, 'tu-orphan');
    fs.writeFileSync(orphan, '');
    fs.utimesSync(orphan, minutesAgo(180), minutesAgo(180));
    run('claude-code-precommit.sh', [], root, mainBash('tu-new', 'ls', 'PreToolUse'), bin);
    expect(fs.existsSync(orphan)).toBe(false);
    expect(fs.existsSync(stampFile(root, 'tu-new'))).toBe(true);
  }, SHELL_TEST_TIMEOUT);
});

// --- C ---------------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('C: a bracketed path is literal; only a .. segment is refused', () => {
  it('a Next.js path with [...slug] that the main thread changed is recorded; a path with a .. segment is not', async () => {
    const root = await project();
    const { bin } = stub();
    const rel = 'app/[...slug]/page.tsx';
    write(root, rel, 'export default 1;\n');
    write(root, 'outside.ts', 'x\n');
    run('claude-code-postwrite.sh', [], root, agentWrite('ag-c', rel), bin);
    run('claude-code-postwrite.sh', [], root, agentWrite('ag-c', 'src/../outside.ts'), bin);
    run('claude-code-precommit.sh', [], root, mainBash('tu-c', 'edit', 'PreToolUse'), bin);
    fs.writeFileSync(path.join(root, rel), 'export default 2;\n');
    fs.writeFileSync(path.join(root, 'outside.ts'), 'y\n');
    run('claude-code-team-gate.sh', [], root, mainBash('tu-c', 'edit', 'PostToolUse'), bin);
    expect(lines(marker(root, `${SID}.touched-main`))).toEqual([rel]);
  }, SHELL_TEST_TIMEOUT);
});

// --- D ---------------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('D: one find for a batch of agent paths, not one per path', () => {
  it('200 agent files, one changed by main: exactly one find with -newer runs, and the changed file is recorded', async () => {
    const root = await project();
    const { bin, findLog } = stub(true);
    const many: string[] = [];
    for (let i = 0; i < 200; i++) {
      const rel = `gen/file with space ${i} [x].ts`;
      write(root, rel, 'export const n = 0;\n');
      fs.utimesSync(path.join(root, rel), minutesAgo(20), minutesAgo(20));
      many.push(rel);
    }
    fs.writeFileSync(marker(root, `${SID}.touched-agent.ag-many`), many.join('\n') + '\n');
    run('claude-code-precommit.sh', [], root, mainBash('tu-d', 'edit', 'PreToolUse'), bin);
    fs.writeFileSync(path.join(root, many[137]), 'export const n = 1;\n');
    fs.rmSync(findLog, { force: true });
    run('claude-code-team-gate.sh', [], root, mainBash('tu-d', 'edit', 'PostToolUse'), bin);
    const calls = fs.existsSync(findLog) ? fs.readFileSync(findLog, 'utf8').trim().split('\n').filter((l) => /-c?newer/.test(l)) : [];
    expect(calls).toHaveLength(1);
    expect(lines(marker(root, `${SID}.touched-main`))).toEqual([many[137]]);
  }, SHELL_TEST_TIMEOUT);
});

// --- E ---------------------------------------------------------------------------

describe.skipIf(process.platform === 'win32')('E: an empty or malformed start claim', () => {
  it('a young empty claim (the other copy still writing it) is a duplicate of a first start: no resume, no mark', async () => {
    const root = await project();
    const { bin } = stub();
    fs.writeFileSync(claimFile(root, 'ag-e1'), '');
    fs.writeFileSync(marker(root, `${SID}.ag-e1.receipt`), 'parsed r-0c0c0c0c 0 hold -\n');
    run('claude-code-team-gate.sh', ['notes'], root, startOf(root, 'ag-e1'), bin);
    expect(fs.existsSync(marker(root, `${SID}.ag-e1.async`))).toBe(false);
    expect(fs.existsSync(marker(root, `${SID}.ag-e1.receipt`))).toBe(true);
  }, SHELL_TEST_TIMEOUT);

  it('an old malformed claim is a resume: the mark is written, and the claim is rewritten as resume', async () => {
    const root = await project();
    const { bin } = stub();
    const claim = claimFile(root, 'ag-e2');
    fs.writeFileSync(claim, 'garbage\n');
    fs.utimesSync(claim, minutesAgo(1), minutesAgo(1));
    run('claude-code-team-gate.sh', ['notes'], root, startOf(root, 'ag-e2'), bin);
    expect(fs.existsSync(marker(root, `${SID}.ag-e2.async`))).toBe(true);
    expect(fs.readFileSync(claim, 'utf8').split(' ')[0]).toBe('resume');
  }, SHELL_TEST_TIMEOUT);
});
