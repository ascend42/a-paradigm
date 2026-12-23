/**
 * #note-use: the rows receipt ingest writes for delivered notes, and the one
 * reducer (note-stats.json, the quiet list). Notes and runs are invented.
 * HOME and PARADIGM_LEARNING_HOME are sandboxed by vitest.setup.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { appendLearningRows, pathFor, readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import { noteIndexDir, noteRunLog, readNoteStats, readQuietIds, type NoteManifestRow, type RunDelivery } from './note-index.js';
import { noteUseRows, reduceNoteUse } from './note-use.js';
import { ingestReceipt, type IngestInput } from './receipt.js';

let root: string;
let clock = 0;

beforeEach(() => {
  resetLearningStoreCaches();
  clock = Date.parse('2026-12-01T00:00:00Z');
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'note-use-')));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(process.env.PARADIGM_LEARNING_HOME!, { recursive: true, force: true });
});

const manifest = (rows: Array<Partial<NoteManifestRow> & { id: string }>): void => {
  fs.mkdirSync(noteIndexDir(root), { recursive: true });
  fs.writeFileSync(path.join(noteIndexDir(root), 'notes.json'), JSON.stringify({
    version: 1, built: '2026-12-01T00:00:00.000Z',
    notes: rows.map((r) => ({ agent: 'builder', home: 'repo', tier: 0, triggered: true, derived: false, retired: false, compiled: true, kinds: ['file'], ctx: r.id, created: '2026-06-01T00:00:00.000Z', ...r })),
  }));
};
const use = (note: string, result: 'applied' | 'na' | 'unreported', run: string, extra: Record<string, unknown> = {}): void => {
  clock += 60_000;
  appendLearningRows('note-use', root, [{ timestamp: new Date(clock).toISOString(), run, note, agent: 'paradigm:builder', result, ...extra }]);
};
const stat = (id: string) => reduceNoteUse(root).notes[id];

describe('noteUseRows', () => {
  const delivered: RunDelivery[] = [
    { channel: 'read', id: 'nb-a', kind: 'file', home: 'repo', chars: 100 },
    { channel: 'start', id: 'nb-b', kind: 'situation', home: 'user', chars: 100 },
    { channel: 'read', id: 'nb-c', kind: 'symbol', home: 'user', chars: 100 },
  ];
  const base = { timestamp: 't', run: 'r-1', agent: 'paradigm:builder' };

  it('one row per delivered note: applied, na, or unreported when the receipt has no line for it', () => {
    const rows = noteUseRows(delivered, [{ id: 'nb-a', status: 'applied', text: 'kept the transaction' }, { id: 'nb-b', status: 'na', text: 'not a release' }], base, true);
    expect(rows).toEqual([
      { ...base, note: 'nb-a', note_home: 'repo', result: 'applied', trigger: 'file', reason: 'kept the transaction' },
      { ...base, note: 'nb-b', note_home: 'user', result: 'na', trigger: 'situation', reason: 'not a release' },
      { ...base, note: 'nb-c', note_home: 'user', result: 'unreported', trigger: 'symbol' },
    ]);
    // a form line copied back unfilled is unreported too; no receipt at all: every delivered note unreported
    expect(noteUseRows(delivered, [{ id: 'nb-a', status: 'unreported', text: '' }], base, true).map((r) => r.result)).toEqual(['unreported', 'unreported', 'unreported']);
    expect(noteUseRows(delivered, [], base, true).every((r) => r.result === 'unreported')).toBe(true);
  });

  it('a line for a note that was not delivered is kept apart; a reason is dropped for a repo home', () => {
    const rows = noteUseRows(delivered.slice(0, 1), [{ id: 'nb-a', status: 'na', text: 'why' }, { id: 'nb-invented', status: 'applied', text: 'made up' }], base, false);
    expect(rows).toEqual([
      { ...base, note: 'nb-a', note_home: 'repo', result: 'na', trigger: 'file' },
      { ...base, note: 'nb-invented', result: 'applied', delivered: false },
    ]);
  });
});

describe('receipt ingest writes the note-use rows, and nothing else does', () => {
  const input = (over: Partial<IngestInput> = {}): IngestInput => ({
    event: 'subagent-stop', sessionId: 'sess-1', agentId: 'ag-1', agentType: 'paradigm:builder', model: 'claude-sonnet-5-5', stopHookActive: false, text: null, toolCalls: 3, ...over,
  });
  const deliver = (agentId: string, lines: string[]): void => {
    const file = noteRunLog(root, 'sess-1', agentId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join('\n') + '\n');
  };
  const rows = () => readLearningRows<Record<string, any>>('note-use', root);
  const RECEIPT = 'Done.\n\nRECEIPT --\nitem c1 done src/a.ts:4\nnote nb-a applied kept reserve in the transaction\nnote nb-b na this change is not a release\nnote nb-c <applied | na why>\nEND';

  // @covers #note-use:round-trip seen record
  it('applied, na and unreported, joined by the run id, with no session id, in the user home', () => {
    deliver('ag-1', ['read nb-a file r 120', 'start nb-b situation u 130', 'read nb-c symbol u 90', 'read nb-d file r 80']);
    const r = ingestReceipt(root, input({ text: RECEIPT }));
    expect(rows().map((x) => [x.note, x.result, x.trigger, x.note_home, x.run, x.reason ?? null])).toEqual([
      ['nb-a', 'applied', 'file', 'repo', r.run, 'kept reserve in the transaction'],
      ['nb-b', 'na', 'situation', 'user', r.run, 'this change is not a release'],
      ['nb-c', 'unreported', 'symbol', 'user', r.run, null],
      ['nb-d', 'unreported', 'file', 'repo', r.run, null],
    ]);
    const file = pathFor('note-use', 'user', root);
    expect(file.startsWith(root + path.sep)).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('sess-1');
    expect(readLearningRows<Record<string, any>>('agent-runs', root)[0].notes).toEqual({ delivered: ['nb-a', 'nb-b', 'nb-c', 'nb-d'], applied: 1, na: 1, unreported: 2 });
    // a second event of the same run adds nothing
    ingestReceipt(root, input({ text: RECEIPT, event: 'post-agent' }));
    ingestReceipt(root, input({ text: RECEIPT }));
    expect(rows()).toHaveLength(4);
    expect(fs.readFileSync(noteRunLog(root, 'sess-1', 'ag-1'), 'utf8').trim().split('\n').at(-1)).toBe('ingested');
  });

  // @covers $note-use-record:delivered-and-not-mentioned
  it('no receipt: nothing while the agent is being asked, then every delivered note unreported, once', () => {
    deliver('ag-1', ['read nb-a file r 120', 'read nb-b file u 100']);
    expect(ingestReceipt(root, input({ text: 'I did it.' })).asked).toBe(true);
    expect(rows()).toEqual([]);
    ingestReceipt(root, input({ text: 'Still no form.', stopHookActive: true }));
    expect(rows().map((x) => [x.note, x.result])).toEqual([['nb-a', 'unreported'], ['nb-b', 'unreported']]);
    ingestReceipt(root, input({ text: 'Again.', stopHookActive: true }));
    expect(rows()).toHaveLength(2);
  });

  it('an agent that is never asked (not a Paradigm agent) gets its unreported rows at its stop; a run with no delivery writes none', () => {
    deliver('ag-2', ['read nb-a file r 120']);
    ingestReceipt(root, input({ agentId: 'ag-2', agentType: 'designer', text: 'Looks right.' }));
    expect(rows().map((x) => [x.note, x.result, x.agent])).toEqual([['nb-a', 'unreported', 'designer']]);
    ingestReceipt(root, input({ agentId: 'ag-3', text: 'Report.\n\nRECEIPT --\nitem c1 done x\nEND' }));
    expect(rows()).toHaveLength(1);
    // a note line with no delivery behind it is recorded as not delivered and counts for nothing
    ingestReceipt(root, input({ agentId: 'ag-4', text: 'Report.\n\nRECEIPT --\nitem c1 done x\nnote nb-ghost na never saw it\nEND' }));
    expect(rows().at(-1)).toMatchObject({ note: 'nb-ghost', result: 'na', delivered: false });
    expect(reduceNoteUse(root).notes['nb-ghost']).toBeUndefined();
  });
});

describe('reduceNoteUse: the derived stats and quiet', () => {
  // @covers $note-use-record:three-na-goes-quiet
  it('three na from three runs with no applied makes a note quiet; fewer, or the same run three times, does not', () => {
    manifest([{ id: 'nb-three' }, { id: 'nb-two' }, { id: 'nb-same-run' }, { id: 'nb-applied' }]);
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-three', 'na', run);
    for (const run of ['r-1', 'r-2']) use('nb-two', 'na', run);
    for (let i = 0; i < 3; i++) use('nb-same-run', 'na', 'r-9');
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-applied', 'na', run);
    use('nb-applied', 'applied', 'r-4');
    const stats = reduceNoteUse(root, { now: new Date('2026-12-02T00:00:00Z') });
    expect(stats.notes['nb-three']).toMatchObject({ agent: 'builder', deliveries: 3, na: 3, applied: 0, na_runs: 3, quiet: true });
    // since the third na
    expect(stats.notes['nb-three'].quiet_since).toBe('2026-12-01T00:03:00.000Z');
    expect(stats.notes['nb-two'].quiet).toBe(false);
    expect(stats.notes['nb-same-run']).toMatchObject({ na: 3, na_runs: 1, quiet: false });
    expect(stats.notes['nb-applied']).toMatchObject({ na: 3, applied: 1, quiet: false });
    // written to the machine home, with the list the hooks read
    expect(readNoteStats(root)!.notes['nb-three'].quiet).toBe(true);
    expect([...readQuietIds(root)]).toEqual(['nb-three']);
    expect(pathFor('note-stats', 'machine', root).startsWith(root)).toBe(false);
  });

  // @covers $note-use-record:founder-note-is-not-silenced
  it('a founder-tier note cannot be silenced by three na, or by thirty', () => {
    manifest([{ id: 'nb-founder', tier: 2, home: 'user' }, { id: 'nb-earned', tier: 1 }]);
    for (let i = 0; i < 30; i++) use('nb-founder', 'na', `r-${i}`);
    for (let i = 0; i < 3; i++) use('nb-earned', 'na', `r-${i}`);
    expect(stat('nb-founder')).toMatchObject({ na: 30, na_runs: 10, quiet: false });
    expect(stat('nb-earned').quiet).toBe(true);
    expect([...readQuietIds(root)]).toEqual(['nb-earned']);
  });

  it('a derived trigger goes quiet after two na; unreported counts as nothing; only the last ten deliveries are read', () => {
    manifest([{ id: 'nb-derived', derived: true }, { id: 'nb-silent' }, { id: 'nb-window' }]);
    use('nb-derived', 'na', 'r-1');
    expect(stat('nb-derived').quiet).toBe(false);
    use('nb-derived', 'na', 'r-2');
    expect(stat('nb-derived').quiet).toBe(true);
    for (let i = 0; i < 12; i++) use('nb-silent', 'unreported', `r-${i}`);
    expect(stat('nb-silent')).toMatchObject({ deliveries: 12, unreported: 12, quiet: false });
    // an old applied falls out of the window: three later na runs make it quiet
    use('nb-window', 'applied', 'r-0');
    for (let i = 1; i <= 3; i++) use('nb-window', 'na', `r-${i}`);
    expect(stat('nb-window').quiet).toBe(false);
    for (let i = 4; i <= 12; i++) use('nb-window', 'unreported', `r-${i}`);
    expect(stat('nb-window').quiet).toBe(false);
    for (let i = 13; i <= 15; i++) use('nb-window', 'na', `r-${i}`);
    expect(stat('nb-window')).toMatchObject({ applied: 1, quiet: true });
  });

  it('quiet is reversible: a ruling that resets the note un-quiets it, and no entry file is involved', () => {
    manifest([{ id: 'nb-q' }]);
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-q', 'na', run);
    expect(stat('nb-q').quiet).toBe(true);
    clock += 60_000;
    appendLearningRows('upkeep-queue', root, [{ type: 'ruling', proposal: 'up-1', key: 'trigger-correction|nb-q', ruling: 'kept', at: new Date(clock).toISOString(), reset_notes: ['nb-q'] }]);
    expect(reduceNoteUse(root).notes['nb-q']).toBeUndefined();
    expect([...readQuietIds(root)]).toEqual([]);
    use('nb-q', 'na', 'r-4');
    expect(stat('nb-q')).toMatchObject({ deliveries: 1, quiet: false });
  });

  it('the held-rate counts an applied answer only in a run whose checked claims passed', () => {
    manifest([{ id: 'nb-h', tier: 1 }]);
    const run = (id: string, checked: number, failed: number, blockers = 0): void => {
      appendLearningRows('agent-runs', root, [{ timestamp: '2026-12-01T00:00:00.000Z', run: id, agent_type: 'paradigm:builder', claims: { checked, failed, unchecked: 0 }, blockers, flags: 0 }]);
    };
    run('r-ok', 2, 0);
    run('r-fail', 2, 1);
    run('r-unchecked', 0, 0);
    run('r-blocked', 1, 0, 1);
    for (const r of ['r-ok', 'r-fail', 'r-unchecked', 'r-blocked', 'r-no-row']) use('nb-h', 'applied', r);
    // three runs had a checked claim; one of them held
    expect(stat('nb-h').held_rate).toBeCloseTo(1 / 3);
    expect(stat('nb-h')).toMatchObject({ applied: 5, quiet: false });
  });

  it('never throws on an empty or broken store, and feeds nothing to the Classroom ledgers', () => {
    expect(reduceNoteUse(root).notes).toEqual({});
    fs.mkdirSync(path.dirname(pathFor('note-use', 'user', root)), { recursive: true });
    fs.writeFileSync(pathFor('note-use', 'user', root), 'not json\n{"note":"../../x","result":"na","run":"r"}\n{"note":"nb-ok","result":"na","run":"r","timestamp":"2026-12-01T00:00:00.000Z"}\n');
    expect(Object.keys(reduceNoteUse(root).notes)).toEqual(['nb-ok']);
    for (const ledger of ['classroom-certifications', 'classroom-exercises', 'notebook-refs'] as const) {
      expect(readLearningRows(ledger, root)).toEqual([]);
    }
  });
});
