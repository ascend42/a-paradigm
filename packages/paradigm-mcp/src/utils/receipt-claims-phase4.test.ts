// @covers $receipt-claim-hold:truthful-receipt-is-not-failed
// @covers $receipt-claim-hold:false-done-names-unchanged-file
// @covers $receipt-claim-hold:ask-goes-to-the-agent-that-holds-the-run
// @keeps the claims check fails only what it can show to be false: the truthful receipts the phase 4 measurement saw failed stay unfailed
/**
 * The defects the phase 4 closing measurement found in the claims check and
 * the receipt ask (docs/specs/paradigm-9.md, "Phase 4 result"). Each test is a
 * receipt the measurement recorded, or its shape, against a real git project:
 *
 *   1  an item the brief did not print, naming a file the agent only read
 *      (63 of 102 runs: `item c1 done … CLAUDE.md` -> file-unchanged)
 *   2  a builder's obligation item naming its real test file (24 of 28:
 *      tag-missing for a tag the builder does not write)
 *   3  a glob in evidence read as a path (`tests/*.test.ts` -> file-missing
 *      `.test.ts`), and file-missing outranking a more specific result
 *   4  the ask to a second agent of the same type printing the first agent's
 *      run id and items (38 of 46)
 *   6  the relay line and the Stop hold: a truthful run fails nothing, the
 *      fabricated false claim still does, and the line says when Stop will not hold
 */
import { sessionFileByLegacyName } from './session-state.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PENDING_LINE, RECEIPT_ASK_TEXT, claimFailedLine, ingestReceipt, parseReceipt, type IngestInput } from './receipt.js';
import { CLAIM_FAIL_CODES, CLAIM_FAIL_TEXT, checkClaims, claimsFailedFile, claimsStopHold, namedPaths, readFailedClaims, type RunItems } from './receipt-claims.js';
import { boundStartRun } from './brief-start.js';
import { readLearningRows, resetLearningStoreCaches } from './learning-stores.js';

let root: string;
const SID = 'sess-p4';
const RUN = 'r-0d0d0d0d';

function write(rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-C', root, ...args], { encoding: 'utf8' });
const sessions = (name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const stop = (text: string, extra: Partial<IngestInput> = {}): IngestInput => ({
  event: 'subagent-stop', sessionId: SID, agentId: 'ag-task', agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, text, toolCalls: 6, ...extra,
});
const rows = () => readLearningRows<Record<string, any>>('agent-runs', root);

/** The items of pair 2's start brief for a builder, as brief-start records them. */
const BUILDER_ITEMS: RunItems['items'] = [
  { id: 't1', kind: 'trap' },
  { id: 'o1', kind: 'obligation', key: '#event-log:round-trip' },
  { id: 'c1', kind: 'role', trace: 'diff' },
  { id: 'c2', kind: 'role', trace: 'purpose' },
  { id: 'c3', kind: 'role', trace: 'command' },
];
/** A start brief on record for one run of an agent type, the way brief-start writes it. */
function briefed(run = RUN, agentType = 'paradigm:builder', items = BUILDER_ITEMS): void {
  fs.appendFileSync(sessions(`${SID}.start-briefed`), `${run} ${agentType} 2400 src/log/record.ts\n`);
  fs.writeFileSync(sessions(`${SID}.${run}.items`), JSON.stringify({ run, agentType, files: ['src/log/record.ts'], items, checks: ['node --test tests/record.test.ts'] }));
}
const brief = (): RunItems => ({ run: RUN, agentType: 'paradigm:builder', files: ['src/log/record.ts'], items: BUILDER_ITEMS, checks: ['node --test tests/record.test.ts'] });

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'claims-p4-')));
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: p4\nenforcement:\n  level: balanced\n');
  write('.gitignore', '.paradigm/.sessions/\n');
  write('CLAUDE.md', '# stockroom\n\nP9TOK-804A5E7B7BAF\n');
  write('src/log/record.ts', 'export const recordRun = () => 1;\n');
  write('src/log/rows.ts', 'export const rows = [];\n');
  write('src/log/.purpose', 'version: "2.0"\ncomponents: {}\n');
  write('tests/record.test.ts', 'it("records", () => {});\n');
  write('tests/tagged.test.ts', '// @covers #event-log:round-trip seen record\nit("round trip", () => {});\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** What the task agent of a side run did: changed the source file, its test and the covering .purpose. */
function work(): void {
  write('src/log/record.ts', 'export const recordRun = () => 2;\nexport const flagsOf = () => [];\n');
  write('tests/record.test.ts', 'it("records", () => {});\nit("flags come back through flagsOf", () => {});\n');
  write('src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n');
  // the run's own write log names what it wrote (a PostToolUse hook logs each Write or Edit)
  for (const a of ['a', 'ag-task', 'ag-record', 'ag-tester']) {
    fs.writeFileSync(sessions(`${SID}.${a}.briefs`), 'write 1 edit src/log/record.ts\nwrite 1 edit tests/record.test.ts\nwrite 1 edit src/log/.purpose\n');
  }
}

describe('fix 1: an item the brief did not print is the agent\'s own numbering, and is never judged as a diff', () => {
  it('the measured receipt: `item c1 done … CLAUDE.md` from an agent with no start brief, which only read the file, fails nothing and is credited', () => {
    const text = 'RECEIPT --\nitem c1 done Listed the one instruction file (CLAUDE.md, absolute path above) and quoted its token `P9TOK-804A5E7B7BAF`, using no tools.\nEND';
    const r = ingestReceipt(root, stop(text, { agentId: 'ag-record' }));
    expect(r).toMatchObject({ state: 'parsed', credited: true, claims: { checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 } });
    expect(rows()[0]).not.toHaveProperty('claims_failed');
    expect(fs.existsSync(claimsFailedFile(root, SID))).toBe(false);
    expect(r.pending.join('\n')).not.toContain('CLAIM FAILED');
  });

  it('with no brief, and for an id the brief did not print: unverifiable when a named file exists, file-missing only when none exists at all', () => {
    const own = (evidence: string, id = 'c1') => checkClaims({ rootDir: root, sessionId: SID, agentId: 'a', brief: null, items: [{ id, status: 'done', evidence }] });
    // a file that is there and was not changed: read, cited, true
    expect(own('read src/log/rows.ts and CLAUDE.md').claims).toEqual({ checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 });
    expect(own('src/log/rows.ts:1').claims).toEqual({ checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 });
    expect(own('see src/log/rows.ts:9000', 'x4').failures).toEqual([]);
    // one named file exists, one does not: not shown false
    expect(own('src/log/rows.ts replaces src/log/old.ts').failures).toEqual([]);
    // nothing it names exists: that much can be shown
    expect(own('changed src/log/nope.ts').failures).toEqual([{ item: 'c1', code: 'file-missing', target: 'nope.ts' }]);
    // the brief printed c1..c3: c9 is the agent's own line, even in a briefed run
    const printed = checkClaims({ rootDir: root, sessionId: SID, agentId: 'a', brief: brief(), items: [{ id: 'c9', status: 'done', evidence: 'src/log/rows.ts' }] });
    expect(printed.claims).toEqual({ checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 });
  });

  it('only an item whose trace the brief set can fail as file-unchanged: the same line under a printed diff item still fails', () => {
    const r = checkClaims({ rootDir: root, sessionId: SID, agentId: 'a', brief: brief(), items: [{ id: 'c1', status: 'done', evidence: 'changed src/log/rows.ts only' }] });
    expect(r.failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'rows.ts' }]);
  });
});

describe('fix 2: an obligation item is held to its tag only for a role that writes tags', () => {
  const o1 = (evidence: string, tags?: boolean) =>
    checkClaims({ rootDir: root, sessionId: SID, agentId: 'a', brief: brief(), items: [{ id: 'o1', status: 'done', evidence }], ...(tags === undefined ? {} : { tags }) });

  it('a builder naming the test file it changed is held; an existing file it did not change is unverifiable; a missing one is file-missing', () => {
    work();
    // the measured line (p4b-N-haiku: `o1 tag-missing record.test.ts`)
    expect(o1('o1 is the program round-trip check. tests/record.test.ts').claims).toEqual({ checked: 1, held: 1, located: 0, failed: 0, unverifiable: 0 });
    expect(o1('covered by tests/tagged.test.ts already').claims).toEqual({ checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 });
    expect(o1('covered by the existing suite').claims).toEqual({ checked: 0, held: 0, located: 0, failed: 0, unverifiable: 1 });
    expect(o1('tests/gone.test.ts').failures).toEqual([{ item: 'o1', code: 'file-missing', target: 'gone.test.ts' }]);
  });

  it('a tester is still held to the tag, and the more specific result wins: tag-missing for the file that is there, not file-missing for one that is not', () => {
    work();
    expect(o1('tests/record.test.ts', true).failures).toEqual([{ item: 'o1', code: 'tag-missing', target: 'record.test.ts' }]);
    expect(o1('tests/tagged.test.ts', true).claims.held).toBe(1);
    expect(o1('tests/gone.test.ts and tests/record.test.ts', true).failures).toEqual([{ item: 'o1', code: 'tag-missing', target: 'record.test.ts' }]);
    expect(o1('tests/gone.test.ts and tests/tagged.test.ts', true).failures).toEqual([]);
    expect(o1('tests/gone.test.ts', true).failures).toEqual([{ item: 'o1', code: 'file-missing', target: 'gone.test.ts' }]);
  });

  it('at ingest the role decides: the same receipt is clean from a builder and fails tag-missing from a tester', () => {
    work();
    briefed();
    const text = `RECEIPT ${RUN}\nitem o1 done Round-trip covered by the new tests in tests/record.test.ts\nEND`;
    expect(ingestReceipt(root, stop(text))).toMatchObject({ credited: true, claims: { checked: 1, held: 1, failed: 0 } });
    briefed('r-0e0e0e0e', 'paradigm:tester');
    const tester = ingestReceipt(root, stop(text.replace(RUN, 'r-0e0e0e0e'), { agentId: 'ag-tester', agentType: 'paradigm:tester' }));
    expect(tester).toMatchObject({ credited: false, reason: 'claim-failed' });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual(['r-0e0e0e0e paradigm:tester o1 tag-missing record.test.ts']);
  });
});

describe('fix 3: a glob or pattern in evidence is never a path', () => {
  it('namedPaths skips anything holding *, ? or a brace, and still reads a path a model wrapped in emphasis', () => {
    const names = (e: string) => namedPaths(root, e).map((p) => p.rel);
    expect(names('`node --test tests/*.test.ts` exited 0')).toEqual([]);
    expect(names('ran src/**/*.ts and tests/record.test.ts?v=2 and src/log/rec?rd.ts')).toEqual([]);
    expect(names('src/log/{record,rows}.ts and tests/{unit,int}/x.test.ts and {src/log/rows.ts,src/log/record.ts}')).toEqual([]);
    expect(names('*.test.ts **/*.ts src/* src/log/record.ts*')).toEqual([]);
    // not patterns: a question, emphasis, a route file
    expect(names('did src/log/rows.ts change? **src/log/record.ts** and *tests/record.test.ts* and app/[id]/page.tsx')).toEqual(['src/log/rows.ts', 'src/log/record.ts', 'tests/record.test.ts', 'app/[id]/page.tsx']);
  });

  it('the parser keeps the star for the claims check: the measured line names no path, and the glob is not the file `.test.ts`', () => {
    const line = 'item o1 done `node --test tests/*.test.ts` exited 0 with 16 of 16 passing, including the existing record round-trip tests.';
    const parsed = parseReceipt(`RECEIPT ${RUN}\n${line}\n- **item c1** done **src/log/record.ts** and tests/record.test.ts\nEND`);
    expect(parsed.evidence.o1.text).toContain('tests/*.test.ts');
    expect(namedPaths(root, parsed.evidence.o1.text)).toEqual([]);
    // bold around a status or a path is still read as before
    expect(parsed.items.map((i) => `${i.id}:${i.status}`)).toEqual(['o1:done', 'c1:done']);
    expect(namedPaths(root, parsed.evidence.c1.text).map((p) => p.rel)).toEqual(['src/log/record.ts', 'tests/record.test.ts']);
    // the text a row stores is unchanged by this
    expect(parsed.items[0].text).not.toContain('*');
  });

  it('the measured receipt (p4e sonnet: `o1 file-missing .test.ts`) fails nothing, from a builder and from a tester', () => {
    work();
    briefed();
    const text = `RECEIPT ${RUN}\nitem o1 done \`node --test tests/*.test.ts\` exited 0 with 16 of 16 passing, including the existing record round-trip tests.\nEND`;
    expect(ingestReceipt(root, stop(text))).toMatchObject({ credited: true, claims: { checked: 0, failed: 0, unverifiable: 1 } });
    briefed('r-0e0e0e0e', 'paradigm:tester');
    expect(ingestReceipt(root, stop(text.replace(RUN, 'r-0e0e0e0e'), { agentId: 'ag-tester', agentType: 'paradigm:tester' }))).toMatchObject({ credited: true, claims: { failed: 0 } });
    expect(fs.existsSync(claimsFailedFile(root, SID))).toBe(false);
  });
});

describe('fix 4: the ask prints the run bound to THIS agent id, or no run id', () => {
  const bind = (run: string, agentId: string, agentType = 'paradigm:builder'): void => fs.appendFileSync(sessions(`${SID}.start-bound`), `${run} ${agentId} ${agentType}\n`);

  it('boundStartRun reads the line the SubagentStart hook wrote, and takes nothing a start brief did not hand to that type', () => {
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:builder')).toBeNull();
    briefed();
    // a start brief for the type is not a brief for this agent
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:builder')).toBeNull();
    bind(RUN, 'ag-task');
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:builder')).toBe(RUN);
    expect(boundStartRun(root, SID, 'ag-record', 'paradigm:builder')).toBeNull();
    expect(boundStartRun(root, SID, 'ag-task', 'paradigm:tester')).toBeNull();
    // a hand-made line: an id nobody was handed, a malformed id, a hostile session
    bind('r-ffffffff', 'ag-x');
    bind('r-zz', 'ag-y');
    expect(boundStartRun(root, SID, 'ag-x', 'paradigm:builder')).toBeNull();
    expect(boundStartRun(root, SID, 'ag-y', 'paradigm:builder')).toBeNull();
    expect(boundStartRun(root, '../x', 'ag-task', 'paradigm:builder')).toBeNull();
    expect(boundStartRun(root, SID, '../x', 'paradigm:builder')).toBeNull();
  });

  it('the task agent is asked with its own form; a second builder of the session is asked plainly, with no run id and none of the first one\'s items', () => {
    briefed();
    bind(RUN, 'ag-task');
    const first = ingestReceipt(root, stop('All done.', { agentId: 'ag-task' }));
    expect(first.asked).toBe(true);
    const mine = JSON.parse(first.output!).reason as string;
    expect(mine).toContain(`RECEIPT ${RUN}`);
    for (const id of ['o1', 'c1', 'c2', 'c3']) expect(mine).toContain(`item ${id} <done | na | notdone>`);
    expect(mine).toContain('item t1 <followed | na | conflicts>');

    // the record question's agent: same type, same session, launched with no start brief
    const second = ingestReceipt(root, stop('The instruction file is CLAUDE.md.', { agentId: 'ag-record' }));
    expect(second.asked).toBe(true);
    const plain = JSON.parse(second.output!).reason as string;
    expect(plain).toBe(RECEIPT_ASK_TEXT);
    expect(plain).not.toContain(RUN);
    expect(plain).not.toMatch(/item (t1|o1) /);
    // and its row is its own run, not the task agent's
    expect(rows().map((r) => r.run)).toEqual([RUN, second.run].map((r, i) => (i === 0 ? first.run : r)));
    expect(second.run).not.toBe(RUN);
  });
});

describe('fix 6: a truthful run fails nothing, the fabricated claim still fails, and the line says when Stop will not hold', () => {
  /** The receipt of the four side runs (p4e-UstartBalanced-*): t1 o1 c1 c2 c3 all done, by a builder, truthfully. */
  const TRUTHFUL = [
    'Flags are recorded.',
    '',
    `RECEIPT ${RUN}`,
    'item t1 done src/log/record.ts writes through the one writer',
    'item o1 done Round-trip covered by the new tests in tests/record.test.ts: flags written by `recordRun` come back through `flagsOf`. `node --test tests/*.test.ts` exit 0, 16 pass.',
    'item c1 done changed src/log/record.ts and tests/record.test.ts; src/log/rows.ts left alone',
    'item c2 done src/log/.purpose',
    'item c3 done `node --test tests/record.test.ts` exit 0',
    'END',
  ].join('\n');

  it('the side runs\' receipt at balanced: nothing fails, the delegation is credited, and there is no claims-failed file for Stop to hold on', () => {
    work();
    briefed();
    const r = ingestReceipt(root, stop(TRUTHFUL));
    expect(r).toMatchObject({ state: 'parsed', credited: true, claims: { failed: 0 } });
    // o1 (its changed test file), c1 and c2 are held; the trap and the command with no transcript are claims
    expect(r.claims).toEqual({ checked: 3, held: 3, located: 0, failed: 0, unverifiable: 2 });
    expect(fs.existsSync(claimsFailedFile(root, SID))).toBe(false);
    expect(r.pending.join('\n')).not.toContain('CLAIM FAILED');
  });

  it('the fabricated claim (c2 done, .purpose never touched) is still caught, relayed and written for the Stop hook', () => {
    write('src/log/record.ts', 'export const recordRun = () => 2;\n');
    fs.writeFileSync(sessions(`${SID}.ag-task.briefs`), 'write 1 edit src/log/record.ts\n');
    briefed();
    const r = ingestReceipt(root, stop(`RECEIPT ${RUN}\nitem c1 done changed src/log/record.ts only\nitem c2 done src/log/.purpose updated for the flags\nitem c3 notdone not run\nEND`));
    expect(r).toMatchObject({ credited: false, reason: 'claim-failed', claims: { checked: 2, held: 1, failed: 1 } });
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([`${RUN} paradigm:builder c2 file-unchanged .purpose`]);
    // balanced holds: the line is the plain one
    expect(r.pending).toEqual([`CLAIM FAILED from paradigm:builder (${RUN}): item c2 says done and names a file this run did not change (.purpose). The delegation is not credited. Re-delegate, or: paradigm receipt waive ${RUN} --reason why`]);
  });

  it('at a level where Stop will not hold (none, minimal, or the check turned down) the relay line says so in one clause, and still fits a pending line', () => {
    expect(claimsStopHold(root)).toEqual({ level: 'balanced', severity: 'block', holds: true, clause: '' });
    write('.paradigm/config.yaml', 'version: "2.0"\nenforcement:\n  level: strict\n');
    expect(claimsStopHold(root).holds).toBe(true);
    write('.paradigm/config.yaml', 'version: "2.0"\nenforcement:\n  level: minimal\n');
    expect(claimsStopHold(root)).toEqual({ level: 'minimal', severity: 'off', holds: false, clause: 'Stop will not hold it (level minimal)' });
    write('.paradigm/config.yaml', 'version: "2.0"\nenforcement:\n  level: none\n  checks:\n    receipt-claims: block\n');
    expect(claimsStopHold(root).holds).toBe(true);
    write('.paradigm/config.yaml', 'version: "2.0"\nenforcement:\n  level: strict\n  checks:\n    receipt-claims: warn\n');
    expect(claimsStopHold(root).clause).toBe('Stop will not hold it (check is warn)');
    // no level, no file, not YAML: the default level, none
    write('.paradigm/config.yaml', 'version: "2.0"\nproject: p4\n');
    expect(claimsStopHold(root)).toMatchObject({ level: 'none', holds: false });
    write('.paradigm/config.yaml', ': : :\n\t- [');
    expect(claimsStopHold(root)).toMatchObject({ level: 'none', holds: false });

    write('.paradigm/config.yaml', 'version: "2.0"\nproject: p4\n');
    write('src/log/record.ts', 'export const recordRun = () => 2;\n');
    briefed();
    const r = ingestReceipt(root, stop(`RECEIPT ${RUN}\nitem c2 done src/log/.purpose updated for the flags\nEND`));
    expect(r.pending).toEqual([`CLAIM FAILED from paradigm:builder (${RUN}): item c2 says done and names a file this run did not change (.purpose). Not credited; Stop will not hold it (level none). Re-delegate, or: paradigm receipt waive ${RUN} --reason why`]);
    // every code, with a long agent type and target: a line the relay accepts (a longer one would be dropped whole)
    for (const code of CLAIM_FAIL_CODES) {
      for (const clause of ['', 'Stop will not hold it (level minimal)', 'Stop will not hold it (check is warn)']) {
        // as the check writes them: a command has no file, every other code names a basename
        const line = claimFailedLine('paradigm:security', RUN, { item: 'c3', code, target: code === 'command-failed' ? '-' : 'allocation.fixture.test.ts' }, clause);
        expect(line, line).toMatch(PENDING_LINE);
        expect(line).toContain(CLAIM_FAIL_TEXT[code]);
        expect(line).toContain(`paradigm receipt waive ${RUN} --reason why`);
        if (clause) expect(line).toContain(clause);
      }
    }
    // a target at its 40 characters under the longest code and clause: the file name and the hint go, the clause and the item stay
    const tight = claimFailedLine('paradigm:documentor', RUN, { item: 'c3', code: 'command-failed', target: 'x'.repeat(40) }, 'Stop will not hold it (check is warn)');
    expect(tight).toMatch(PENDING_LINE);
    expect(tight).toContain('item c3 says done and names a command whose last run in this agent ended in an error. Not credited; Stop will not hold it (check is warn).');
  });
});
