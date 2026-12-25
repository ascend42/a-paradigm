// @covers $receipt-claim-hold:false-done-names-unchanged-file
// @keeps the claims rework: failed claims clear by shared work, a bare .purpose is never resolved, negatives need the baseline, the task files come from the prompt
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import { execFile, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import * as os from 'os';
import * as path from 'path';
import { sessionFileByLegacyName } from './session-state.js';
import { candidateTokens, promptPaths } from './brief-start.js';
import { ingestReceipt, parseReceipt, type IngestInput } from './receipt.js';
import { relaySummary } from './relay.js';
import { readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import {
  checkClaims, claimsFailedFile, readFailedClaims, recordFailedClaims, resolveFailedClaims, type RunItems, type RunWork,
} from './receipt-claims.js';

const SID = 'sess-rework';
const AID = 'ag-rework';
let root: string;

const sessions = (name: string): string => {
  const f = sessionFileByLegacyName(root, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  return f;
};
const write = (rel: string, content: string): void => {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
const baseline = (): void => fs.writeFileSync(sessions(`${SID}.${AID}.bash-baseline`), '');
/** A baseline as the PreToolUse Bash hook writes it in a repository: it always names the start commit. */
const baselineAtHead = (): void => fs.writeFileSync(sessions(`${SID}.${AID}.bash-baseline`), `#head ${execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()}\n`);
const briefs = (text: string): void => fs.writeFileSync(sessions(`${SID}.${AID}.briefs`), text);

function brief(items: RunItems['items'], extra: Partial<RunItems> = {}): RunItems {
  return { run: 'r-1a1a1a1a', agentType: 'paradigm:builder', files: [], items, checks: [], ...extra };
}

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-rework-')));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('resolveFailedClaims: a clean receipt clears only the work its failed claim came from', () => {
  const fail = (run: string, agent = 'paradigm:builder'): void =>
    recordFailedClaims(root, SID, run, agent, [{ item: 'c1', code: 'file-unchanged', target: 'x.ts' }]);
  /** Resolve a clean run's receipt for the given files of each run (no agent ids): the run's own work is `run`. */
  const resolve = (run: string, m: Record<string, string[]>, agent = 'paradigm:builder'): void => {
    const work = (r: string): RunWork => ({ run: r, agentId: null, files: new Set(m[r] ?? []) });
    resolveFailedClaims(root, SID, agent, work(run), work);
  };

  it('the same run clears its own failed claim', () => {
    fail('r-aaaaaaaa');
    resolve('r-aaaaaaaa', {});
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([]);
  });

  it('an unrelated run with no shared file does not clear it', () => {
    fail('r-aaaaaaaa');
    resolve('r-bbbbbbbb', { 'r-aaaaaaaa': ['a.ts'], 'r-bbbbbbbb': ['b.ts'] });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(1);
  });

  it('a run that shares a file clears it', () => {
    fail('r-aaaaaaaa');
    resolve('r-bbbbbbbb', { 'r-aaaaaaaa': ['a.ts', 'shared.ts'], 'r-bbbbbbbb': ['shared.ts'] });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([]);
  });

  it('no known files on either side does not clear it', () => {
    fail('r-aaaaaaaa');
    resolve('r-bbbbbbbb', {});
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(1);
  });

  it('an unrelated agent type never clears it, even for the same files', () => {
    fail('r-aaaaaaaa', 'paradigm:tester');
    resolve('r-aaaaaaaa', { 'r-aaaaaaaa': ['a.ts'] });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(1);
  });
});

describe('recordFailedClaims appends, so runs ending together keep every line', () => {
  // Twelve separate processes record one run each at the same time. A read-then-rewrite loses lines between one run's read and
  // its write; an append keeps them all. (Run by tsx, so it loads this TypeScript module as the hooks do not.)
  it('twelve processes recording at once: all twelve lines are there', async () => {
    const RC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'receipt-claims.ts');
    const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const script = path.join(os.tmpdir(), `append-child-${process.pid}-${Date.now()}.mts`);
    fs.writeFileSync(script, `import { recordFailedClaims } from ${JSON.stringify(RC)};\nconst [root, sid, run] = process.argv.slice(2);\nrecordFailedClaims(root, sid, run, 'paradigm:builder', [{ item: 'c1', code: 'file-missing', target: 'x.ts' }]);\n`);
    const runs = Array.from({ length: 12 }, (_, i) => `r-${(i + 1).toString(16).padStart(8, '0')}`);
    try {
      await Promise.all(runs.map((run) => new Promise<void>((resolve, reject) => {
        execFile(process.execPath, ['--import', 'tsx', script, root, SID, run], { cwd: PKG }, (err) => (err ? reject(err) : resolve()));
      })));
      const lines = readFailedClaims(claimsFailedFile(root, SID));
      for (const run of runs) expect(lines.some((l) => l.startsWith(`${run} `))).toBe(true);
      expect(lines).toHaveLength(runs.length);
    } finally {
      fs.rmSync(script, { force: true });
    }
  }, 120_000);
});

describe('a bare .purpose is never resolved to the root\'s file', () => {
  const purposeBrief = brief([{ id: 'c2', kind: 'role', trace: 'purpose' }]);
  const check = () => checkClaims({
    rootDir: root, sessionId: SID, agentId: AID, brief: purposeBrief,
    items: [{ id: 'c2', status: 'done', evidence: 'updated the .purpose for the flags' }],
  });

  it('held when this run changed a .purpose file', () => {
    baseline();
    briefs('write 1 edit src/orders/.purpose\n');
    expect(check().claims).toMatchObject({ held: 1, failed: 0 });
  });

  it('unverifiable when this run changed no .purpose file', () => {
    baseline();
    briefs('write 1 edit src/orders/allocation.ts\n');
    expect(check().claims).toMatchObject({ held: 0, failed: 0, unverifiable: 1 });
  });
});

describe('negatives need a complete baseline and whole git', () => {
  const unchanged = () => checkClaims({
    rootDir: root, sessionId: SID, agentId: AID, brief: brief([{ id: 'c1', kind: 'role', trace: 'diff' }]),
    items: [{ id: 'c1', status: 'done', evidence: 'changed src/y.ts only' }],
  });

  it('with a baseline, a named file this run did not change fails as file-unchanged', () => {
    write('src/y.ts', 'export const y = 1;\n');
    execFileSync('git', ['init', '-q', root]); // the folder is a repository: git answers
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A']);
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base']);
    baselineAtHead();
    briefs('write 1 edit src/x.ts\n');
    write('src/x.ts', 'export const x = 1;\n');
    expect(unchanged().failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'y.ts' }]);
  });

  it('the same claim in a folder with no git is unverifiable, not failed, even with a baseline', () => {
    write('src/y.ts', 'export const y = 1;\n');
    baseline();
    briefs('write 1 edit src/x.ts\n');
    write('src/x.ts', 'export const x = 1;\n');
    expect(unchanged().claims).toMatchObject({ failed: 0, unverifiable: 1 });
  });

  it('a false claim still fails in a repository: a named file git shows clean that no log names', () => {
    write('src/y.ts', 'export const y = 1;\n');
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A']);
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base']);
    baselineAtHead();
    briefs('write 1 edit src/x.ts\n');
    write('src/x.ts', 'export const x = 1;\n');
    expect(unchanged().failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'y.ts' }]);
  });

  it('with no baseline, the same claim is unverifiable, not failed', () => {
    write('src/y.ts', 'export const y = 1;\n');
    briefs('write 1 edit src/x.ts\n');
    write('src/x.ts', 'export const x = 1;\n');
    expect(unchanged().claims).toMatchObject({ failed: 0, unverifiable: 1 });
  });

  it('a .git that cannot answer makes the same claim unverifiable, not failed', () => {
    write('src/y.ts', 'export const y = 1;\n');
    baseline();
    briefs('write 1 edit src/x.ts\n');
    write('src/x.ts', 'export const x = 1;\n');
    fs.mkdirSync(path.join(root, '.git'));
    expect(unchanged().claims).toMatchObject({ failed: 0, unverifiable: 1 });
  });
});

describe('extra files: the task\'s own files come from the prompt, up to 16 paths per line', () => {
  const diffBrief = (taskFiles: string[]) => brief([{ id: 'c1', kind: 'role', trace: 'diff' }], { files: ['a/1.ts', 'a/2.ts', 'a/3.ts'], taskFiles });

  it('four task files, all written, and a line naming one of them: nothing fails', () => {
    baseline();
    briefs('write 1 edit a/1.ts\nwrite 1 edit a/2.ts\nwrite 1 edit a/3.ts\nwrite 1 edit a/4.ts\n');
    for (const f of ['a/1.ts', 'a/2.ts', 'a/3.ts', 'a/4.ts']) write(f, 'export {};\n');
    const r = checkClaims({ rootDir: root, sessionId: SID, agentId: AID, brief: diffBrief(['a/1.ts', 'a/2.ts', 'a/3.ts', 'a/4.ts']), items: [{ id: 'c1', status: 'done', evidence: 'changed a/1.ts only' }] });
    expect(r.failures).toEqual([]);
  });

  it('a line with no path is unverifiable even when a real extra file was written', () => {
    baseline();
    briefs('write 1 edit a/1.ts\nwrite 1 edit a/9.ts\n');
    write('a/1.ts', 'export {};\n');
    write('a/9.ts', 'export {};\n');
    const r = checkClaims({ rootDir: root, sessionId: SID, agentId: AID, brief: diffBrief(['a/1.ts']), items: [{ id: 'c1', status: 'done', evidence: 'everything went fine' }] });
    expect(r.failures).toEqual([]);
    expect(r.claims.unverifiable).toBe(1);
  });

  it('a real extra file the line does not name still fails', () => {
    baseline();
    briefs('write 1 edit a/1.ts\nwrite 1 edit a/9.ts\n');
    write('a/1.ts', 'export {};\n');
    write('a/9.ts', 'export {};\n');
    const r = checkClaims({ rootDir: root, sessionId: SID, agentId: AID, brief: diffBrief(['a/1.ts']), items: [{ id: 'c1', status: 'done', evidence: 'changed a/1.ts only' }] });
    expect(r.failures).toEqual([{ item: 'c1', code: 'extra-files', target: '9.ts' }]);
  });
});

describe('candidateTokens: keep-out phrasing', () => {
  it('"`a.ts` is not yours" keeps a.ts out', () => {
    expect(candidateTokens('`a.ts` is not yours. Edit `b.ts`.')).toEqual(['b.ts']);
  });

  it('a keep-out heading and its list end at the first line that is not a list item', () => {
    expect(candidateTokens('Stay out of:\n- a.ts\n- b.ts\nEdit c.ts')).toEqual(['c.ts']);
  });

  it('a blank line between the heading and the list is skipped; the list is still keep-out', () => {
    expect(candidateTokens('Stay out of:\n\n- a.ts\n\nEdit c.ts')).toEqual(['c.ts']);
  });

  it('a line that is not an item ends the list: a live list after it is live', () => {
    expect(candidateTokens('Do not touch:\n- a.ts\n\nEdit w.ts\n- x.ts')).toEqual(['w.ts', 'x.ts']);
  });

  it('"must not touch" is a keep-out phrase', () => {
    expect(candidateTokens('You must not touch `q.ts`.')).toEqual([]);
  });
});

describe('promptPaths: the task\'s path names, not components and not kept out', () => {
  it('names the path tokens that are not kept out, with any :line removed', () => {
    expect(promptPaths(root, 'Edit `src/a/b.ts` and `src/c/d.ts:12`. Stay out of `src/e/f.ts`.')).toEqual(['src/a/b.ts', 'src/c/d.ts']);
  });
});

// ── Ingest: brief-wrong, relay counts, run mismatch, open blockers ──

const RUN_A = 'r-1a1a1a1a';
const RUN_B = 'r-2b2b2b2b';
const ingestAs = (text: string, agentId = AID, agentType = 'paradigm:builder'): ReturnType<typeof ingestReceipt> => {
  // a transcript with a Read and a Bash call: the run did work, so a receipt can be credited
  const transcriptPath = path.join(root, `${agentId}-${Math.random().toString(36).slice(2, 8)}.jsonl`);
  const call = (id: string, name: string, input: Record<string, string>): string => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
  fs.writeFileSync(transcriptPath, [JSON.stringify({ type: 'user', message: { role: 'user', content: 'the task' } }), call('toolu_0', 'Read', { file_path: 'x' }), call('toolu_1', 'Bash', { command: 'ls' })].join('\n') + '\n');
  const input: IngestInput = { event: 'subagent-stop', sessionId: SID, agentId, agentType, model: 'claude-haiku-5-5', stopHookActive: false, text, toolCalls: 4, transcriptPath };
  return ingestReceipt(root, input);
};
/** A start brief on record for one run, as brief-start writes it, touching the given files. */
function startedRun(run: string, files: string[] = ['src/log/record.ts']): void {
  fs.appendFileSync(sessions(`${SID}.start-briefed`), `${run} paradigm:builder 2400 ${files[0]}\n`);
  fs.writeFileSync(sessions(`${SID}.${run}.items`), JSON.stringify({ run, agentType: 'paradigm:builder', files, taskFiles: files, items: [{ id: 'c1', kind: 'role', trace: 'diff' }], checks: [] }));
}

describe('brief-wrong: the claims are judged without the brief, and a false claim is still caught', () => {
  it('a false claim naming a missing file fails with no brief, and the receipt keeps its credit-keeping blocker', () => {
    write('src/log/record.ts', 'export {};\n');
    startedRun(RUN_A);
    const r = ingestAs(`RECEIPT ${RUN_A}\nblocker brief-wrong src/log/record.ts the brief named the wrong file\nitem c1 done changed src/log/nope.ts only\nEND`);
    expect(r).toMatchObject({ reason: 'claim-failed', claims: { failed: 1 } });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([`${RUN_A} paradigm:builder c1 file-missing nope.ts`]);
  });
});

describe('relay: brief-wrong and waiting-on are not blockers; a real blocker is; the agent-runs row agrees', () => {
  it('two credit-keeping codes and one real blocker count one blocker', () => {
    write('src/log/record.ts', 'export {};\n');
    startedRun(RUN_A);
    ingestAs(`RECEIPT ${RUN_A}\nblocker brief-wrong src/log/record.ts wrong brief\nblocker waiting-on src/log/record.ts waiting\nblocker cannot-observe ui nothing to run\nEND`);
    const row = readLearningRows<Record<string, any>>('agent-runs', root).at(-1);
    expect(row?.blockers).toBe(1);
    const relay = relaySummary(root);
    expect(relay.blockers7d).toBe(1);
    expect(relay.keys.reduce((n, k) => n + k.blockers, 0)).toBe(1);
  });
});

describe('r-none and the run mismatch line', () => {
  it('r-none is no run id; a real id is', () => {
    expect(parseReceipt('RECEIPT r-none\nitem c1 done x\nEND').run).toBeNull();
    expect(parseReceipt(`RECEIPT ${RUN_A}\nitem c1 done x\nEND`).run).toBe(RUN_A);
  });

  it('RUN MISMATCH appears when the receipt names another run, and not for r-none or the matching id', () => {
    startedRun(RUN_A);
    for (const a of ['ag-m1', 'ag-m2', 'ag-m3']) fs.appendFileSync(sessions(`${SID}.start-bound`), `${RUN_A} ${a} paradigm:builder\n`);
    const other = ingestAs(`RECEIPT ${RUN_B}\nitem c1 done x\nEND`, 'ag-m1');
    expect(other.pending.join('\n')).toContain('RUN MISMATCH');
    const none = ingestAs('RECEIPT r-none\nitem c1 done x\nEND', 'ag-m2');
    expect(none.pending.join('\n')).not.toContain('RUN MISMATCH');
    const same = ingestAs(`RECEIPT ${RUN_A}\nitem c1 done x\nEND`, 'ag-m3');
    expect(same.pending.join('\n')).not.toContain('RUN MISMATCH');
  });
});

describe('open blockers clear by the same rule as failed claims', () => {
  const blockersPath = (): string => sessionFileByLegacyName(root, `${SID}.blockers`);
  it('an unrelated run does not clear another run\'s open blocker; the same run and a shared file do', () => {
    // a run's blocker is held open
    write('src/log/record.ts', 'export {};\n');
    startedRun(RUN_A);
    ingestAs(`RECEIPT ${RUN_A}\nblocker cannot-observe ui nothing to run\nEND`, 'ag-o1');
    expect(fs.readFileSync(blockersPath(), 'utf8')).toContain(`paradigm:builder ${RUN_A} cannot-observe ui`);
    // a clean run that shares no file leaves it open
    startedRun(RUN_B, ['src/other/unrelated.ts']);
    write('src/other/unrelated.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-o2.briefs`), 'write 1 edit src/other/unrelated.ts\n');
    ingestAs(`RECEIPT ${RUN_B}\nitem c1 done changed src/other/unrelated.ts only\nEND`, 'ag-o2');
    expect(fs.readFileSync(blockersPath(), 'utf8')).toContain(RUN_A);
    // a clean run that shares a file clears it
    startedRun('r-3c3c3c3c', ['src/log/record.ts']);
    fs.writeFileSync(sessions(`${SID}.ag-o3.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT r-3c3c3c3c\nitem c1 done changed src/log/record.ts only\nEND', 'ag-o3');
    expect(fs.existsSync(blockersPath()) ? fs.readFileSync(blockersPath(), 'utf8') : '').not.toContain(RUN_A);
  });
});

// @covers $receipt-claim-hold:ask-goes-to-the-agent-that-holds-the-run
describe('same work by agent id, by writes, and with no known files (failed claims and open blockers)', () => {
  const BLOCKER = 'RECEIPT --\nitem c1 notdone\nblocker cannot-observe ui no way to run the app\nEND';
  const CLEAN = 'RECEIPT --\nitem c1 done changed src/log/record.ts only\nEND';
  const FALSE_CLAIM = 'RECEIPT --\nitem c1 done changed src/log/nope.ts only\nEND';
  const blockers = (): string => (fs.existsSync(sessionFileByLegacyName(root, `${SID}.blockers`)) ? fs.readFileSync(sessionFileByLegacyName(root, `${SID}.blockers`), 'utf8') : '');
  const failed = (): string[] => readFailedClaims(claimsFailedFile(root, SID));
  const wrote = (agent: string, ...files: string[]): void => {
    fs.writeFileSync(sessions(`${SID}.${agent}.briefs`), files.map((f) => `write 1 edit ${f}\n`).join(''));
  };

  it('an unbound agent raises a blocker, is resumed with the same agent id and returns clean: the blocker clears', () => {
    write('src/log/record.ts', 'export {};\n');
    ingestAs(BLOCKER, 'ag-u1');
    expect(blockers()).toContain('cannot-observe ui');
    // A resumed return under the same agent id: its earlier receipt state is cleared first (receipt.ts skips a return after a parsed one).
    fs.rmSync(sessions(`${SID}.ag-u1.receipt`), { force: true });
    const back = ingestAs(CLEAN, 'ag-u1');
    expect(back).toMatchObject({ credited: true });
    expect(blockers()).not.toContain('cannot-observe ui');
  });

  it('the same agent id clears its own failed claim after a resume under a new run id', () => {
    write('src/log/record.ts', 'export {};\n');
    ingestAs(FALSE_CLAIM, 'ag-f1');
    expect(failed()).toHaveLength(1);
    fs.rmSync(sessions(`${SID}.ag-f1.receipt`), { force: true });
    ingestAs(CLEAN, 'ag-f1');
    expect(failed()).toEqual([]);
  });

  it('an unrelated agent of the same type that wrote other files: the blocker stays', () => {
    write('src/log/record.ts', 'export {};\n');
    write('src/a.ts', 'export {};\n');
    write('src/b.ts', 'export {};\n');
    wrote('ag-x1', 'src/a.ts');
    ingestAs(BLOCKER, 'ag-x1');
    expect(blockers()).toContain('cannot-observe ui');
    wrote('ag-x2', 'src/b.ts');
    expect(ingestAs('RECEIPT --\nitem c1 done changed src/b.ts only\nEND', 'ag-x2')).toMatchObject({ credited: true });
    expect(blockers()).toContain('cannot-observe ui');
  });

  it('two unbound runs that wrote the same file: the blocker clears', () => {
    write('src/log/record.ts', 'export {};\n');
    write('src/shared.ts', 'export {};\n');
    wrote('ag-s1', 'src/shared.ts');
    ingestAs(BLOCKER, 'ag-s1');
    expect(blockers()).toContain('cannot-observe ui');
    wrote('ag-s2', 'src/shared.ts');
    expect(ingestAs('RECEIPT --\nitem c1 done changed src/shared.ts only\nEND', 'ag-s2')).toMatchObject({ credited: true });
    expect(blockers()).not.toContain('cannot-observe ui');
  });

  it('no files known on the older run: the blocker clears, and the failed claim stays', () => {
    write('src/log/record.ts', 'export {};\n');
    ingestAs(BLOCKER, 'ag-n1');
    expect(blockers()).toContain('cannot-observe ui');
    ingestAs(CLEAN, 'ag-n2');
    expect(blockers()).not.toContain('cannot-observe ui');
    ingestAs(FALSE_CLAIM, 'ag-n3');
    expect(failed()).toHaveLength(1);
    ingestAs(CLEAN, 'ag-n4');
    expect(failed()).toHaveLength(1);
  });
});

// ── Rework S1 to S9: shared mentions, keep-out phrasing, brief-wrong, cross-type clears, the failed-claim limit ──

/** A start record whose covered files and prompt-named files are given apart (`files` is what the brief covered). */
function startedWith(run: string, agentType: string, files: string[], taskFiles: string[]): void {
  fs.appendFileSync(sessions(`${SID}.start-briefed`), `${run} ${agentType} 2400 ${files[0]}\n`);
  fs.writeFileSync(sessions(`${SID}.${run}.items`), JSON.stringify({ run, agentType, files, taskFiles, items: [{ id: 'c1', kind: 'role', trace: 'diff' }], checks: [] }));
}

describe('S1: a prompt-named shared file does not make unrelated runs the same work; plain words are not paths', () => {
  it('two unrelated runs that both name CLAUDE.md in their prompts: the blocker stays', () => {
    write('src/log/a.ts', 'export {};\n');
    write('src/log/b.ts', 'export {};\n');
    startedWith(RUN_A, 'paradigm:builder', ['src/log/a.ts'], ['src/log/a.ts', 'CLAUDE.md']);
    ingestAs(`RECEIPT ${RUN_A}\nitem c1 notdone\nblocker tool-missing ui no tool\nEND`, 'ag-p1');
    const blockersFile = sessionFileByLegacyName(root, `${SID}.blockers`);
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain(`paradigm:builder ${RUN_A} tool-missing`);
    startedWith(RUN_B, 'paradigm:builder', ['src/log/b.ts'], ['src/log/b.ts', 'CLAUDE.md']);
    expect(ingestAs(`RECEIPT ${RUN_B}\nitem c1 na nothing to do\nEND`, 'ag-p2')).toMatchObject({ credited: true });
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain(`paradigm:builder ${RUN_A} tool-missing`);
  });

  it('promptPaths keeps a leading `[` that belongs to the path, and drops one that wraps it', () => {
    expect(promptPaths(root, 'Edit [id]/page.ts and app/[slug]/view.ts [see src/log/record.ts].')).toEqual(['[id]/page.ts', 'app/[slug]/view.ts', 'src/log/record.ts']);
  });

  it('promptPaths drops plain words ("and/or", "e.g.") and keeps real paths and files with an extension', () => {
    write('src/log/record.ts', 'export {};\n');
    expect(promptPaths(root, 'Check and/or e.g. the rules: see src/log/record.ts and CLAUDE.md.')).toEqual(['src/log/record.ts', 'CLAUDE.md']);
  });
});

describe('S2 and S8: keep-out phrasing governs only what it governs', () => {
  it('a work list after "Edit only these files; do not touch anything else:" is live', () => {
    expect(candidateTokens('Edit only these files; do not touch anything else:\n- src/a.ts\n- src/b.ts')).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('a work list after "Do not touch anything else. Edit only:" is live', () => {
    expect(candidateTokens('Do not touch anything else. Edit only:\n- src/a.ts')).toEqual(['src/a.ts']);
  });

  it('"Edit src/a.ts; src/b.ts is not yours." keeps src/a.ts and drops src/b.ts', () => {
    expect(candidateTokens('Edit src/a.ts; src/b.ts is not yours.')).toEqual(['src/a.ts']);
  });
});

describe('S3: a rejected brief clears nothing, and its unjudged claims do not earn credit', () => {
  it('a brief-wrong receipt whose claim names a file the brief would have judged is not credited, and says why', () => {
    write('src/log/record.ts', 'export {};\n');
    startedRun(RUN_A);
    const r = ingestAs(`RECEIPT ${RUN_A}\nblocker brief-wrong src/log/record.ts the brief is for another task\nitem c1 done changed src/log/record.ts only\nEND`, 'ag-w0');
    expect(r.credited).toBe(false);
    // N2: an unjudged receipt prints only NOT CREDITED, and its reason says why
    expect(r.pending).toEqual([expect.stringContaining('NOT CREDITED')]);
    expect(r.pending.join('\n')).not.toMatch(/work is credited/);
    expect(r.reason).toBe('brief-wrong');
  });

  it('a brief-wrong receipt does not clear an open blocker that shares a file with it', () => {
    write('src/log/record.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-w1.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 notdone\nblocker cannot-observe ui no way to run the app\nEND', 'ag-w1');
    const blockersFile = sessionFileByLegacyName(root, `${SID}.blockers`);
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('cannot-observe ui');
    fs.writeFileSync(sessions(`${SID}.ag-w2.briefs`), 'write 1 edit src/log/record.ts\n');
    expect(ingestAs('RECEIPT --\nblocker brief-wrong src/log/record.ts wrong brief\nitem c1 na the brief is for another task\nEND', 'ag-w2')).toMatchObject({ credited: true });
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('cannot-observe ui');
  });

  it('a brief-wrong receipt does not clear an earlier failed claim that shares a file with it', () => {
    write('src/log/record.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-f5.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 done changed src/log/nope.ts only\nEND', 'ag-f5');
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(1);
    fs.writeFileSync(sessions(`${SID}.ag-f6.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nblocker brief-wrong src/log/record.ts wrong brief\nitem c1 na the brief is for another task\nEND', 'ag-f6');
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(1);
  });
});

describe('S6: wrong-agent and cannot-observe blockers are cleared by another owned agent type on a shared file', () => {
  it('a builder\'s wrong-agent blocker is cleared by a tester that wrote the same file', () => {
    write('src/log/record.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-b1.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 notdone\nblocker wrong-agent ui not mine\nEND', 'ag-b1');
    const blockersFile = sessionFileByLegacyName(root, `${SID}.blockers`);
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('wrong-agent ui');
    fs.writeFileSync(sessions(`${SID}.ag-t1.briefs`), 'write 1 edit src/log/record.ts\n');
    // a tester with done work (not an all-na receipt: N1) clears it on the shared file
    expect(ingestAs('RECEIPT --\nitem c1 done changed src/log/record.ts only\nEND', 'ag-t1', 'paradigm:tester')).toMatchObject({ credited: true });
    expect(fs.existsSync(blockersFile) ? fs.readFileSync(blockersFile, 'utf8') : '').not.toContain('wrong-agent ui');
  });

  it('a builder\'s tool-missing blocker is NOT cleared by a tester: the same-type rule still holds for other codes', () => {
    write('src/log/record.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-b2.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 notdone\nblocker tool-missing ui no tool\nEND', 'ag-b2');
    fs.writeFileSync(sessions(`${SID}.ag-t2.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 na it was the tester\nEND', 'ag-t2', 'paradigm:tester');
    const blockersFile = sessionFileByLegacyName(root, `${SID}.blockers`);
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('tool-missing ui');
  });
});

describe('S9: a clear and a read keep the same failed-claim window', () => {
  it('one clear of 150 failed-claim lines keeps the other 149', () => {
    for (let i = 1; i <= 150; i++) {
      const run = `r-${i.toString(16).padStart(8, '0')}`;
      recordFailedClaims(root, SID, run, 'paradigm:builder', [{ item: 'c1', code: 'file-missing', target: 'x.ts' }]);
    }
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(150);
    const only = (r: string): RunWork => ({ run: r, agentId: null, files: new Set() });
    resolveFailedClaims(root, SID, 'paradigm:builder', only('r-00000005'), only, {});
    expect(readFailedClaims(claimsFailedFile(root, SID))).toHaveLength(149);
  });
});

describe('B2: keep-out phrasing, one table: each phrase and the files it leaves live', () => {
  const TABLE: Array<[string, string, string[]]> = [
    ['an earlier Edit does not make a forbidden list live', 'Edit src/a.ts. Stay out of:\n- src/b.ts\n- src/c.ts', ['src/a.ts']],
    ['"except:" makes the list after it the work', 'Do not edit anything except:\n- src/a.ts\n- src/b.ts', ['src/a.ts', 'src/b.ts']],
    ['"other than:" makes the list after it the work', 'Do not touch any files other than:\n- src/a.ts', ['src/a.ts']],
    ['"except X" inline leaves X live', 'Do not edit anything except src/a.ts', ['src/a.ts']],
    ['"but X" inline leaves X live', 'Do not edit anything but src/a.ts', ['src/a.ts']],
    ['bare paths after a keep-out path inherit keep-out', 'Do not touch src/a.ts; src/b.ts', []],
    ['a work list after "Edit only these files; do not touch anything else:" is live', 'Edit only these files; do not touch anything else:\n- src/a.ts\n- src/b.ts', ['src/a.ts', 'src/b.ts']],
    ['a work list after "Do not touch anything else. Edit only:" is live', 'Do not touch anything else. Edit only:\n- src/a.ts', ['src/a.ts']],
    ['"Edit src/a.ts; src/b.ts is not yours." keeps only a.ts', 'Edit src/a.ts; src/b.ts is not yours.', ['src/a.ts']],
    ['"others are editing ...: do not touch them" keeps both out', 'others are editing c.ts, d.ts: do not touch them', []],
    // T6: each keep-out wording (the forbidden file is out) beside the live file it must not take with it
    ['"Do not touch X, and edit W": W is live', 'Do not touch src/x.ts, and edit src/w.ts', ['src/w.ts']],
    ['"Leave X alone and fix W": W is live', 'Leave src/x.ts alone and fix src/w.ts', ['src/w.ts']],
    ['"Do not edit X, only W": W is live', 'Do not edit src/x.ts, only src/w.ts', ['src/w.ts']],
    ['a bold heading with blank lines between its items: all out', '**Do not touch:**\n- src/x.ts\n\n- src/y.ts\n\nEdit src/w.ts', ['src/w.ts']],
    ['a Markdown heading: out', '# Do not touch:\n- src/x.ts\nEdit src/w.ts', ['src/w.ts']],
    ['a curly apostrophe: out', 'Don\u2019t touch src/x.ts. Edit src/w.ts', ['src/w.ts']],
    ['"Another agent is editing X: do not touch it": X is out', 'Another agent is editing src/x.ts: do not touch it. Edit src/w.ts', ['src/w.ts']],
    ['"X must not be changed": X is out', 'src/x.ts must not be changed. Edit src/w.ts', ['src/w.ts']],
    ['a keep-out list with blank lines between its items: all out', 'Stay out of:\n- src/x.ts\n\n- src/y.ts\n\nEdit src/w.ts', ['src/w.ts']],
    ['"Never edit" is a keep-out phrase', 'Never edit src/x.ts. Fix src/a.ts.', ['src/a.ts']],
    ['a verb after "but" starts a new clause', 'Do not edit src/x.ts but fix src/a.ts.', ['src/a.ts']],
    ['"but do not touch" keeps only its own file out', 'Fix src/a.ts, but do not touch src/x.ts.', ['src/a.ts']],
    ['a work list after "Leave everything else alone:" is live', 'You own these files. Leave everything else alone:\n- src/a.ts', ['src/a.ts']],
    ["\"can't edit\" in a bug description is not a keep-out phrase", "Fix the bug where users can't edit an order in src/form.ts", ['src/form.ts']],
    ['"You should not edit" is one', 'You should not edit src/x.ts. Fix src/a.ts.', ['src/a.ts']],
    ['a file named after "anything else" stays kept out', 'Fix src/a.ts. Do not touch anything else, including src/x.ts', ['src/a.ts']],
    ['a work list after "do not touch other files:" is live', 'Edit only these; do not touch other files:\n- src/a.ts', ['src/a.ts']],
    ['"files other than:" makes the list the work', 'Do not touch files other than:\n- src/a.ts', ['src/a.ts']],
    ['"Leave these alone:" still heads a keep-out list', 'Fix src/a.ts. Leave these alone:\n- src/x.ts', ['src/a.ts']],
  ];
  // candidateTokens keeps the sentence's trailing period on a token; namedFiles and promptPaths strip it, so the table does too
  it.each(TABLE)('%s', (_name, prompt, expected) => {
    expect(candidateTokens(prompt).map((t) => t.replace(/[.,:;)\]]+$/, ''))).toEqual(expected);
  });
});

describe('N1: a cross-type clear needs the clearing agent\'s done work; a read-only role clears only cannot-observe', () => {
  const wroteBuilder = (): string => {
    write('src/log/record.ts', 'export {};\n');
    fs.writeFileSync(sessions(`${SID}.ag-n0.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 notdone\nblocker wrong-agent ui not mine\nEND', 'ag-n0');
    return sessionFileByLegacyName(root, `${SID}.blockers`);
  };

  it('an all-na tester receipt clears nothing across types', () => {
    const blockersFile = wroteBuilder();
    fs.writeFileSync(sessions(`${SID}.ag-n1.briefs`), 'write 1 edit src/log/record.ts\n');
    expect(ingestAs('RECEIPT --\nitem c1 na it was the tester\nEND', 'ag-n1', 'paradigm:tester')).toMatchObject({ credited: true });
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('wrong-agent ui');
  });

  it('a read-only reviewer with done work clears cannot-observe on a shared file', () => {
    write('src/log/record.ts', 'export {};\n');
    const blockersFile = sessionFileByLegacyName(root, `${SID}.blockers`);
    fs.writeFileSync(sessions(`${SID}.ag-n2.briefs`), 'write 1 edit src/log/record.ts\n');
    ingestAs('RECEIPT --\nitem c1 notdone\nblocker cannot-observe ui no way to run\nEND', 'ag-n2');
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('cannot-observe ui');
    fs.writeFileSync(sessions(`${SID}.ag-n3.briefs`), 'write 1 edit src/log/record.ts\n');
    expect(ingestAs('RECEIPT --\nitem c1 done read the record, no change\nEND', 'ag-n3', 'paradigm:reviewer')).toMatchObject({ credited: true });
    expect(fs.existsSync(blockersFile) ? fs.readFileSync(blockersFile, 'utf8') : '').not.toContain('cannot-observe ui');
  });

  it('a read-only reviewer does NOT clear wrong-agent, even with done work on the shared file', () => {
    const blockersFile = wroteBuilder();
    fs.writeFileSync(sessions(`${SID}.ag-n4.briefs`), 'write 1 edit src/log/record.ts\n');
    expect(ingestAs('RECEIPT --\nitem c1 done read the record, no change\nEND', 'ag-n4', 'paradigm:reviewer')).toMatchObject({ credited: true });
    expect(fs.readFileSync(blockersFile, 'utf8')).toContain('wrong-agent ui');
  });
});

describe('N4: a deletion git shows and no log names is unverifiable for an obligation item too', () => {
  it('an obligation item whose test file was deleted (no complete picture) is unverifiable; a file that never existed still fails', () => {
    write('tests/gone.test.ts', 'it("x", () => {});\n');
    write('src/log/record.ts', 'export {};\n');
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A']);
    execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base']);
    fs.rmSync(path.join(root, 'tests', 'gone.test.ts'));
    const obligation = (evidence: string) => checkClaims({
      rootDir: root, sessionId: SID, agentId: AID,
      brief: brief([{ id: 'o1', kind: 'obligation', key: '#event-log:round-trip' }]),
      items: [{ id: 'o1', status: 'done', evidence }],
    });
    expect(obligation('tests/gone.test.ts')).toMatchObject({ failures: [], claims: { failed: 0, unverifiable: 1 } });
    expect(obligation('tests/never.test.ts').failures).toEqual([{ item: 'o1', code: 'file-missing', target: 'never.test.ts' }]);
  });
});
