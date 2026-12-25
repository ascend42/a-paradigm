// @keeps 9.0.2: a resumed agent (SubagentStart with a finished earlier leg) is judged again, takes no brief and holds a running mark
/**
 * A resumed agent (9.0.2). SendMessage to a finished agent starts it again with the same agent id,
 * and no launch hook runs for it. At SubagentStart of an agent that already has a receipt state in
 * this session, claude-code-team-gate.sh removes that state (so the next return is judged), writes
 * the agent's <agent>.async mark (a background resume gets no PostToolUse(Agent)), and leaves the
 * start-brief binding and the launch count alone: a resume is not a launch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { buildStartBrief, boundStartRun, startBlockFile } from '../../paradigm-mcp/src/utils/brief-start.js';
import { ingestReceipt } from '../../paradigm-mcp/src/utils/receipt.js';
import { pathFor } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902-resume';
const AGENT = 'ag-resume';
const RUN = 'r-0c0c0c0c';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));
const lines = (f: string): string[] => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : []);
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function stub(): string {
  const bin = tempDir('paradigm-902-resume-bin-');
  const state = tempDir('paradigm-902-resume-state-');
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

function run(script: string, args: string[], root: string, input: object, bin: string): Out {
  const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script)), ...args], {
    input: JSON.stringify({ cwd: root, ...input }),
    cwd: root,
    env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root), PARADIGM_HOOK_MONITOR_OFF: '1' },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A repository with a covered source file, the static index, and the session's items for RUN. */
async function project(): Promise<string> {
  resetLearningStoreCaches();
  const root = tempDir('paradigm-902-resume-');
  dirs.push(root);
  write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902-resume\n');
  write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n    traps:\n      - "Every row goes through the one writer."\n');
  write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
  await rebuildStaticFiles(root);
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  fs.writeFileSync(marker(root, `${SID}.brief-ok`), '');
  fs.writeFileSync(marker(root, `${SID}.${RUN}.items`), JSON.stringify({
    run: RUN, agentType: 'paradigm:builder', files: ['src/log/record.ts'], checks: [],
    items: [{ id: 't1', kind: 'trap' }, { id: 'c1', kind: 'role', trace: 'diff' }],
  }));
  known(root);
  return root;
}

const ingest = (root: string, event: 'handback' | 'subagent-stop', text: string, toolCalls = 4) =>
  ingestReceipt(root, { event, sessionId: SID, agentId: AGENT, agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, text, toolCalls });
const blockedText = `Blocked.\n\nRECEIPT ${RUN}\nitem t1 notdone the disk was full\nitem c1 notdone nothing written\nblocker material-missing src/log/record.ts the disk was full\nEND`;
const cleanText = `Done.\n\nRECEIPT ${RUN}\nitem t1 done every row goes through the one writer in src/log/record.ts\nitem c1 done changed src/log/record.ts in this run\nEND`;
const resumeInput = (root: string, agent = AGENT): object => ({ session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: agent, agent_type: 'paradigm:builder' });
const receiptFile = (root: string): string => marker(root, `${SID}.${AGENT}.receipt`);
const asyncFile = (root: string): string => marker(root, `${SID}.${AGENT}.async`);
/** Rows of one learning store, whichever home the config put them in (repo, user or machine). */
const storeRows = (artifact: 'agent-runs' | 'team-funnel', root: string, agent: string): string[] =>
  (['repo', 'user', 'machine'] as const).flatMap((h) => lines(pathFor(artifact, h, root))).filter((l) => l.includes(agent));
/** The judged-return rows the ingest appends for this agent (agent-runs: one per judged return). */
const runRows = (root: string): string[] => storeRows('agent-runs', root, AGENT);
const funnelRows = (root: string): string[] => storeRows('team-funnel', root, 'receipt-ingest');

describe.skipIf(process.platform === 'win32')('9.0.2: a resumed agent is judged again, takes no brief, and holds its mark while it runs', () => {
  it('a blocked return, a resume, then a clean return: the second is recorded and credited, and the first run\'s blocker clears', async () => {
    const root = await project();
    const bin = stub();
    const first = ingest(root, 'subagent-stop', blockedText);
    expect(first.credited).toBe(false);
    expect(lines(marker(root, `${SID}.blockers`)).some((l) => l.includes('material-missing'))).toBe(true);
    expect(fs.existsSync(receiptFile(root))).toBe(true);

    // the resume: SubagentStart again with the same agent id
    const resumed = run('claude-code-team-gate.sh', ['notes'], root, resumeInput(root), bin);
    expect([resumed.status, resumed.stderr]).toEqual([0, '']);
    expect(fs.existsSync(receiptFile(root))).toBe(false); // the earlier leg's state is gone: the next return is judged
    expect(fs.existsSync(asyncFile(root))).toBe(true); // and the agent holds its mark while it runs

    const second = ingest(root, 'subagent-stop', cleanText);
    expect(second.credited, JSON.stringify(second)).toBe(true);
    expect(lines(marker(root, `${SID}.blockers`)).some((l) => l.includes('material-missing'))).toBe(false); // the blocker clears
    expect(fs.existsSync(asyncFile(root))).toBe(false); // gone after it stops
    expect(funnelRows(root)).toHaveLength(1);
  }, SHELL_TEST_TIMEOUT);

  it('a resumed agent does not take or spend a brief that waits for another agent', async () => {
    const root = await project();
    const bin = stub();
    ingest(root, 'subagent-stop', blockedText); // AGENT has a finished earlier leg
    // another builder's launch, and its brief, waiting
    const launch = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_other',
      tool_input: { description: 'do it', prompt: 'Record flags in src/log/record.ts', subagent_type: 'paradigm:builder', run_in_background: false } };
    run('claude-code-team-gate.sh', [], root, launch, bin);
    const brief = buildStartBrief(root, launch)!;
    const stash = startBlockFile(root, SID, brief.run);
    const before = fs.readFileSync(stash, 'utf8');
    expect(before).not.toBe('');

    run('claude-code-team-gate.sh', ['notes'], root, resumeInput(root), bin);
    expect(boundStartRun(root, SID, AGENT, 'paradigm:builder')).toBeNull();
    expect(fs.readFileSync(stash, 'utf8')).toBe(before); // not spent
    expect(lines(marker(root, `${SID}.start-bound`))).toEqual([]);
    expect(lines(marker(root, `${SID}.launches-taken`))).toEqual([]);

    // the agent that really starts still gets the brief
    run('claude-code-team-gate.sh', ['notes'], root, { session_id: SID, transcript_path: '/t.jsonl', hook_event_name: 'SubagentStart', agent_id: 'ag-new', agent_type: 'paradigm:builder' }, bin);
    expect(boundStartRun(root, SID, 'ag-new', 'paradigm:builder')).toBe(brief.run);
  }, SHELL_TEST_TIMEOUT);

  it('two stop events of one leg (handback, then SubagentStop) record one judged return', async () => {
    const root = await project();
    fs.writeFileSync(asyncFile(root), '');
    ingest(root, 'handback', cleanText);
    ingest(root, 'subagent-stop', cleanText);
    expect(runRows(root)).toHaveLength(1);
  }, SHELL_TEST_TIMEOUT);

  it('the same first start delivered twice (project and plugin hooks): one start, nothing resumed, no mark', async () => {
    const root = await project();
    const bin = stub();
    const launch = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_first',
      tool_input: { description: 'do it', prompt: 'Record flags in src/log/record.ts', subagent_type: 'paradigm:builder', run_in_background: false } };
    run('claude-code-team-gate.sh', [], root, launch, bin);
    const brief = buildStartBrief(root, launch)!;
    const start = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: AGENT, agent_type: 'paradigm:builder' };
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    expect(fs.existsSync(asyncFile(root))).toBe(false);
    expect(boundStartRun(root, SID, AGENT, 'paradigm:builder')).toBe(brief.run);
    expect(lines(marker(root, `${SID}.start-bound`))).toHaveLength(1);
  }, SHELL_TEST_TIMEOUT);

  it('a resume after TaskStop (no receipt state, an earlier start claim): recognised, marked, and it takes no brief', async () => {
    const root = await project();
    const bin = stub();
    const start = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: AGENT, agent_type: 'paradigm:builder' };
    run('claude-code-team-gate.sh', ['notes'], root, start, bin); // the first start: claim only
    // the agent was stopped by TaskStop: no receipt, and the first start claim is older than a moment
    fs.writeFileSync(marker(root, `${SID}.started.${AGENT}`), `first ${Math.floor(Date.now() / 1000) - 120}\n`);
    const launch = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_waiting',
      tool_input: { description: 'do it', prompt: 'Record flags in src/log/record.ts', subagent_type: 'paradigm:builder', run_in_background: false } };
    run('claude-code-team-gate.sh', [], root, launch, bin);
    const brief = buildStartBrief(root, launch)!;
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    expect(fs.existsSync(asyncFile(root))).toBe(true);
    expect(boundStartRun(root, SID, AGENT, 'paradigm:builder')).toBeNull();
    expect(fs.readFileSync(startBlockFile(root, SID, brief.run), 'utf8')).not.toBe('');
  }, SHELL_TEST_TIMEOUT);

  it('the start claim keeps the first start epoch as its third word across resumes; a duplicate resume changes nothing', async () => {
    const root = await project();
    const bin = stub();
    const start = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: AGENT, agent_type: 'paradigm:builder' };
    const claim = marker(root, `${SID}.started.${AGENT}`);
    const nowS = Math.floor(Date.now() / 1000);
    // the first start, two minutes ago
    fs.writeFileSync(claim, `first ${nowS - 120}\n`);
    run('claude-code-team-gate.sh', ['notes'], root, start, bin); // resume one
    const one = fs.readFileSync(claim, 'utf8').trim().split(' ');
    expect(one[0]).toBe('resume');
    expect(one[2]).toBe(String(nowS - 120));
    // a second resume, later: the first epoch is the same third word
    fs.writeFileSync(claim, `resume ${nowS - 60} ${nowS - 120}\n`);
    run('claude-code-team-gate.sh', ['notes'], root, start, bin); // resume two
    const two = fs.readFileSync(claim, 'utf8').trim().split(' ');
    expect(two[0]).toBe('resume');
    expect(two[2]).toBe(String(nowS - 120));
    expect(Number(two[1])).toBeGreaterThanOrEqual(nowS);
    // the same resume event delivered again: the claim is not rewritten
    const before = fs.readFileSync(claim, 'utf8');
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    expect(fs.readFileSync(claim, 'utf8')).toBe(before);
  }, SHELL_TEST_TIMEOUT);

  it('the same resume delivered twice: one mark, and no binding', async () => {
    const root = await project();
    const bin = stub();
    const start = { session_id: SID, transcript_path: '/t.jsonl', cwd: root, hook_event_name: 'SubagentStart', agent_id: AGENT, agent_type: 'paradigm:builder' };
    fs.writeFileSync(marker(root, `${SID}.started.${AGENT}`), `first ${Math.floor(Date.now() / 1000) - 120}\n`);
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    run('claude-code-team-gate.sh', ['notes'], root, start, bin);
    expect(fs.existsSync(asyncFile(root))).toBe(true);
    expect(lines(marker(root, `${SID}.start-bound`))).toEqual([]);
  }, SHELL_TEST_TIMEOUT);

  it('a first start (no receipt state) is unchanged: no mark is written for it', async () => {
    const root = await project();
    const bin = stub();
    run('claude-code-team-gate.sh', ['notes'], root, resumeInput(root, 'ag-first'), bin);
    expect(fs.existsSync(marker(root, `${SID}.ag-first.async`))).toBe(false);
    expect(fs.existsSync(marker(root, `${SID}.ag-first.receipt`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('a receipt state that is a symbolic link is refused: nothing is removed and no mark is written', async () => {
    const root = await project();
    const bin = stub();
    const target = path.join(path.dirname(receiptFile(root)), 'real-receipt.txt');
    fs.writeFileSync(target, 'parsed r-0c0c0c0c 0 hold -\n');
    fs.symlinkSync(target, receiptFile(root));
    run('claude-code-team-gate.sh', ['notes'], root, resumeInput(root), bin);
    expect(fs.lstatSync(receiptFile(root)).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).toBe('parsed r-0c0c0c0c 0 hold -\n');
    expect(fs.existsSync(asyncFile(root))).toBe(false);
  }, SHELL_TEST_TIMEOUT);
});
