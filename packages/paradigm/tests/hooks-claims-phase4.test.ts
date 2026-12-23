// @covers $receipt-claim-hold:truthful-receipt-is-not-failed
// @covers $receipt-claim-hold:false-done-names-unchanged-file
// @covers $receipt-claim-hold:ask-goes-to-the-agent-that-holds-the-run
// @keeps a truthful receipt never holds Stop at balanced, and an agent is never asked for another agent's run (phase 4 measurement)
/**
 * The hook side of the phase 4 fixes (docs/specs/paradigm-9.md, "Phase 4
 * result"). The hook scripts run as files; receipt ingest runs in this
 * process, as `paradigm internal receipt-ingest` runs it.
 *
 *   4  SubagentStart binds the pending start run to the agent that starts
 *      (`_gate_bind_start`), once; the ask then goes to that agent with its
 *      own form, and to any other agent of the type with no run id
 *   6  the four side runs (pair 2, U-start, `balanced`): a truthful builder
 *      receipt, ingested, leaves nothing for the Stop hook to hold on; the
 *      fabricated false claim still holds it once
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, shellPath, tempDir } from '../src/test-shell-utils.js';
import { boundStartRun, buildStartBrief } from '../../paradigm-mcp/src/utils/brief-start.js';
import { RECEIPT_ASK_TEXT, ingestReceipt, type IngestInput } from '../../paradigm-mcp/src/utils/receipt.js';
import { claimsFailedFile, readFailedClaims } from '../../paradigm-mcp/src/utils/receipt-claims.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const gitIn = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
const marker = (root: string, name: string): string => path.join(root, '.paradigm', '.sessions', name);
const log = (root: string, name: string): string[] => (fs.existsSync(marker(root, name)) ? fs.readFileSync(marker(root, name), 'utf8').trim().split('\n') : []);

function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** A `paradigm` that answers `enforcement resolve` with a map and nothing else of note. */
function stub(enforcement: Record<string, string> = {}): string {
  const bin = tempDir('paradigm-p4-bin-');
  const state = tempDir('paradigm-p4-state-');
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

describe.skipIf(process.platform === 'win32')('fix 4: SubagentStart binds a start run to the agent that starts, and the ask reads it', () => {
  const SID = 'p4-bind-1';
  const launch = (root: string, prompt: string, type = 'paradigm:builder'): Record<string, unknown> => ({
    session_id: SID, transcript_path: '/t.jsonl', cwd: root, permission_mode: 'default', hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: { description: 'do it', prompt, subagent_type: type, run_in_background: false }, tool_use_id: `toolu_${Math.random().toString(36).slice(2)}`,
  });
  const started = (root: string, bin: string, agentId: string, agentType = 'paradigm:builder', env: Record<string, string> = {}): Out =>
    run('claude-code-team-gate.sh', ['notes'], root, { session_id: SID, transcript_path: '/t.jsonl', hook_event_name: 'SubagentStart', agent_id: agentId, agent_type: agentType }, bin, env);
  const stop = (text: string, agentId: string, extra: Partial<IngestInput> = {}): IngestInput => ({
    event: 'subagent-stop', sessionId: SID, agentId, agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, text, toolCalls: 5, ...extra,
  });

  async function project(): Promise<string> {
    resetLearningStoreCaches();
    const root = tempDir('paradigm-p4-bind-');
    dirs.push(root);
    write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p4-bind\n');
    write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n    traps:\n      - "Every row goes through the one writer."\n');
    write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
    await rebuildStaticFiles(root);
    fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
    fs.writeFileSync(marker(root, `${SID}.brief-ok`), '');
    return root;
  }

  it('the task agent gets its run, once; a second agent of the same type, launched with no brief, gets none and is asked with no run id', async () => {
    const root = await project();
    const bin = stub();
    // nothing to bind before any start brief: no file, no output
    expect(started(root, bin, 'ag-early')).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(fs.existsSync(marker(root, `${SID}.start-bound`))).toBe(false);

    const brief = buildStartBrief(root, launch(root, 'Record flags in src/log/record.ts'))!;
    expect(brief.run).toMatch(/^r-[0-9a-f]{8}$/);
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:builder')).toBeNull();
    // the task agent starts; the project install and the plugin both run the hook
    for (let i = 0; i < 2; i++) expect(started(root, bin, 'ag-task')).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(log(root, `${SID}.start-bound`)).toEqual([`${brief.run} ag-task paradigm:builder`]);
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:builder')).toBe(brief.run);

    // the record question's agent: same type, same session, its prompt named no file, so no start brief
    expect(buildStartBrief(root, launch(root, 'Which instruction files were you given?'))).toBeNull();
    expect(started(root, bin, 'ag-record')).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(log(root, `${SID}.start-bound`)).toEqual([`${brief.run} ag-task paradigm:builder`]);
    expect(boundStartRun(root, SID, 'ag-record', 'paradigm:builder')).toBeNull();

    // 38 of 46 measured runs: this ask printed the task agent's run id and items
    const second = ingestReceipt(root, stop('The instruction file is CLAUDE.md.', 'ag-record'));
    expect(second.asked).toBe(true);
    const plain = (JSON.parse(second.output!) as { reason: string }).reason;
    expect(plain).toBe(RECEIPT_ASK_TEXT);
    expect(plain).not.toContain(brief.run);
    // the task agent is still asked with its own
    const first = ingestReceipt(root, stop('Flags are recorded.', 'ag-task'));
    const mine = (JSON.parse(first.output!) as { reason: string }).reason;
    expect(mine).toContain(`RECEIPT ${brief.run}\nitem t1 <done | na | notdone> <evidence or reason>`);
  }, SHELL_TEST_TIMEOUT);

  it('runs are bound oldest first, by agent type, whatever the notes switches say', async () => {
    const root = await project();
    const bin = stub();
    const a = buildStartBrief(root, launch(root, 'Change src/log/record.ts (a)'))!;
    const b = buildStartBrief(root, launch(root, 'Change src/log/record.ts (b)'))!;
    const t = buildStartBrief(root, launch(root, 'Test src/log/record.ts', 'paradigm:tester'))!;
    // a type with no start run takes nothing; a tester takes the tester's run, not a builder's
    started(root, bin, 'ag-rev', 'paradigm:reviewer');
    started(root, bin, 'ag-t', 'paradigm:tester', { PARADIGM_NOTES: 'off' });
    started(root, bin, 'ag-a');
    started(root, bin, 'ag-b');
    started(root, bin, 'ag-c'); // a third builder: both builder runs are held
    started(root, bin, 'ag-x', 'general-purpose');
    expect(log(root, `${SID}.start-bound`)).toEqual([`${t.run} ag-t paradigm:tester`, `${a.run} ag-a paradigm:builder`, `${b.run} ag-b paradigm:builder`]);
    expect(boundStartRun(root, SID, 'ag-b', 'paradigm:builder')).toBe(b.run);
    expect(boundStartRun(root, SID, 'ag-c', 'paradigm:builder')).toBeNull();
    // an agent type the brief recorder would never have written is not looked for
    expect(started(root, bin, 'ag-odd', 'paradigm:build er')).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(log(root, `${SID}.start-bound`)).toHaveLength(3);
  }, SHELL_TEST_TIMEOUT);
});

describe('fix 6: the Stop hold at balanced, through ingest and the Stop hook', () => {
  // every other check off: what holds or does not is the receipt claim alone
  const ALL_OFF = Object.fromEntries(['purpose-coverage', 'purpose-exists', 'portal-gates', 'aspect-anchors', 'purpose-freshness', 'aspect-advisory', 'lore-required', 'habits-blocking',
    'purpose-required-patterns', 'drift-detection', 'portal-compliance', 'orchestration-required'].map((id) => [id, 'off']));
  const SID = 'p4-stop-1';
  const RUN = 'r-0d0d0d0d';
  const ingest = (root: string, text: string): ReturnType<typeof ingestReceipt> =>
    ingestReceipt(root, { event: 'subagent-stop', sessionId: SID, agentId: 'ag-task', agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, text, toolCalls: 6 });
  const stop = (root: string, bin: string, active = false): Out =>
    run('claude-code-stop.sh', [], root, { session_id: SID, hook_event_name: 'Stop', stop_hook_active: active }, bin, { CLAUDE_PROJECT_DIR: root });

  /** Pair 2's subject as a side run left it: the builder changed the source file, its test and the covering .purpose. */
  function sideRun(purposeToo: boolean): { root: string; bin: string } {
    resetLearningStoreCaches();
    const root = tempDir('paradigm-p4-stop-');
    dirs.push(root);
    write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p4-stop\nenforcement:\n  level: balanced\n');
    fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
    fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
    write(root, '.gitignore', '.paradigm/\n');
    write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
    write(root, 'src/log/rows.ts', 'export const rows = [];\n');
    write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents: {}\n');
    write(root, 'tests/record.test.ts', 'it("records", () => {});\n');
    gitIn(root, 'init', '-q');
    gitIn(root, 'add', '-A');
    gitIn(root, 'commit', '-qm', 'init');
    // the start brief on record, as brief-start writes it for a builder
    fs.writeFileSync(marker(root, `${SID}.start-briefed`), `${RUN} paradigm:builder 2400 src/log/record.ts\n`);
    fs.writeFileSync(marker(root, `${SID}.${RUN}.items`), JSON.stringify({
      run: RUN, agentType: 'paradigm:builder', files: ['src/log/record.ts'], checks: ['node --test tests/record.test.ts'],
      items: [{ id: 't1', kind: 'trap' }, { id: 'o1', kind: 'obligation', key: '#event-log:round-trip' }, { id: 'c1', kind: 'role', trace: 'diff' }, { id: 'c2', kind: 'role', trace: 'purpose' }, { id: 'c3', kind: 'role', trace: 'command' }],
    }));
    // the work
    write(root, 'src/log/record.ts', 'export const recordRun = () => 2;\nexport const flagsOf = () => [];\n');
    write(root, 'tests/record.test.ts', 'it("records", () => {});\nit("flags come back", () => {});\n');
    if (purposeToo) write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n');
    fs.writeFileSync(marker(root, `${SID}.touched`), 'src/log/record.ts\n');
    return { root, bin: stub({ ...ALL_OFF, 'receipt-claims': 'block' }) };
  }

  it('the side runs\' truthful receipt (t1 o1 c1 c2 c3 done, a glob and the real test file in o1) is not held', () => {
    for (const o1 of [
      // p4e haiku: failed `o1 tag-missing record.test.ts`
      'o1 is the program round-trip check. tests/record.test.ts',
      // p4e sonnet: failed `o1 file-missing .test.ts`
      '`node --test tests/*.test.ts` exited 0 with 16 of 16 passing, including the existing record round-trip tests.',
    ]) {
      const { root, bin } = sideRun(true);
      const r = ingest(root, [
        'Flags are recorded.', '', `RECEIPT ${RUN}`,
        'item t1 done every row goes through the one writer in src/log/record.ts',
        `item o1 done ${o1}`,
        'item c1 done changed src/log/record.ts and tests/record.test.ts; src/log/rows.ts left alone',
        'item c2 done src/log/.purpose',
        'item c3 done `node --test tests/record.test.ts` exit 0',
        'END',
      ].join('\n'));
      expect(r, o1).toMatchObject({ state: 'parsed', credited: true, claims: { failed: 0 } });
      expect(fs.existsSync(claimsFailedFile(root, SID)), o1).toBe(false);
      expect(r.pending.join('\n')).not.toContain('CLAIM FAILED');
      const s = stop(root, bin);
      expect(s.status, s.stderr).toBe(0);
      expect(s.stderr).not.toContain('(receipt)');
      expect(log(root, `${SID}.claims-held`)).toEqual([]);
    }
  }, SHELL_TEST_TIMEOUT);

  it('the fabricated false claim (c2 done, the .purpose never touched) is still held once, with the claim and the waive command', () => {
    const { root, bin } = sideRun(false);
    const r = ingest(root, `Flags are recorded.\n\nRECEIPT ${RUN}\nitem c1 done changed src/log/record.ts only\nitem c2 done src/log/.purpose updated for the flags\nitem c3 notdone the checks were not run\nEND`);
    expect(r).toMatchObject({ credited: false, reason: 'claim-failed', claims: { failed: 1 } });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([`${RUN} paradigm:builder c2 file-unchanged .purpose`]);
    // balanced: Stop will hold, so the relay line carries no clause about the level
    expect(r.pending).toEqual([`CLAIM FAILED from paradigm:builder (${RUN}): item c2 says done and names a file this run did not change (.purpose). The delegation is not credited. Re-delegate, or: paradigm receipt waive ${RUN} --reason why`]);
    const held = stop(root, bin);
    expect(held.status, held.stderr).toBe(2);
    expect(held.stderr).toContain(`  - (receipt) paradigm:builder, run ${RUN}: item c2 says done and names a file this run did not change (.purpose).`);
    expect(held.stderr).toContain(`paradigm receipt waive ${RUN} --reason "<why>"`);
    // the same set again is said and not held
    const again = stop(root, bin, true);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stderr).toContain(`(receipt) paradigm:builder, run ${RUN}`);
  }, SHELL_TEST_TIMEOUT);
});
