/**
 * #upkeep: proposals from the derived state, and the rulings that act on
 * them. Proposals never change a note; applyRuling does, through the
 * validating writer. Notes, runs and flags are invented. HOME and
 * PARADIGM_LEARNING_HOME are sandboxed by vitest.setup.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { appendLearningRows, pathFor, readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import { compileNoteIndex, notesForFile, readQuietIds } from './note-index.js';
import { NoteWriteError, type WriteNoteEnv } from './note-triggers.js';
import { loadNotebookEntries } from './notebook-loader.js';
import { listProjectFiles } from './project-files.js';
import { loadTasks } from './task-loader.js';
import {
  applyRuling,
  openProposals,
  refreshUpkeepStatus,
  runUpkeepPass,
  upkeepDoctorRows,
  upkeepStatusFile,
  type UpkeepProposal,
} from './upkeep.js';

let root: string;
let clock = 0;

function write(rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
function note(agent: string, where: 'repo' | 'user', id: string, over: Record<string, unknown> = {}): string {
  const dir = where === 'repo' ? path.join(root, '.paradigm', 'notebooks', agent) : path.join(os.homedir(), '.paradigm', 'notebooks', agent);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.yaml`);
  fs.writeFileSync(file, yaml.dump({
    id, context: `When ${id} applies`, snippet: `Body of ${id}.`, provenance: { source: 'manual' }, confidence: 0.5, concepts: [], tags: [],
    created: '2026-06-01T00:00:00.000Z', updated: '2026-06-01T00:00:00.000Z', ...over,
  }));
  return file;
}
async function env(): Promise<WriteNoteEnv> {
  const aggregation = await aggregateFromDirectory(root);
  return { rootDir: root, index: buildSymbolIndex(aggregation), files: listProjectFiles(root).files };
}
async function compile(): Promise<void> {
  const aggregation = await aggregateFromDirectory(root);
  compileNoteIndex({ rootDir: root, index: buildSymbolIndex(aggregation), aggregation });
}
const tick = (): string => new Date((clock += 60_000)).toISOString();
const use = (id: string, result: 'applied' | 'na' | 'unreported', run: string, reason?: string): void => {
  appendLearningRows('note-use', root, [{ timestamp: tick(), run, note: id, agent: 'paradigm:builder', result, ...(reason ? { reason } : {}) }]);
};
const flag = (code: string, target: string, run: string, session: string): void => {
  const timestamp = tick();
  appendLearningRows('flags', root, [{ timestamp, run, agent_type: 'paradigm:builder', code, target, text: 'free text an agent wrote', severity: 'drawback' }]);
  appendLearningRows('agent-runs', root, [{ timestamp, run, session, agent_type: 'paradigm:builder', claims: { checked: 0, failed: 0, unchecked: 0 }, blockers: 0, flags: 1 }]);
};
const pass = (now = new Date(clock + 60_000)) => runUpkeepPass(root, {}, { now });
const queueFile = (): string => pathFor('upkeep-queue', 'user', root);
const T = { file: 'src/orders/allocation.ts' };

beforeEach(() => {
  resetLearningStoreCaches();
  clock = Date.parse('2026-12-01T00:00:00Z');
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'upkeep-')));
  write('.paradigm/config.yaml', 'project: fixture\n');
  write('src/orders/.purpose', 'components:\n  "#orders":\n    description: Order allocation.\n    path: [allocation.ts]\n');
  write('src/orders/allocation.ts', 'export const reserve = () => 1;\n');
  write('src/hooks/gate.sh', '#!/bin/sh\n');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(path.join(os.homedir(), '.paradigm', 'notebooks'), { recursive: true, force: true });
  fs.rmSync(process.env.PARADIGM_LEARNING_HOME!, { recursive: true, force: true });
});

describe('proposals', () => {
  it('nothing to propose: an empty queue, no doctor row, a status of 0', async () => {
    note('builder', 'repo', 'nb-fine', { trigger: [T] });
    await compile();
    use('nb-fine', 'applied', 'r-1');
    expect(pass()).toMatchObject({ proposed: [], open: 0 });
    expect(fs.existsSync(queueFile())).toBe(false);
    expect(upkeepDoctorRows(root)).toEqual([]);
    expect(fs.readFileSync(upkeepStatusFile(root), 'utf8')).toBe('0\n');
  });

  it('a quiet note becomes one trigger-correction proposal, in the user home, and changes no note', async () => {
    const file = note('builder', 'repo', 'nb-noisy', { trigger: [T] });
    await compile();
    const before = fs.readFileSync(file, 'utf8');
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-noisy', 'na', run, `not this file, run ${run}`);
    const first = pass();
    expect(first.proposed).toEqual([expect.objectContaining({
      type: 'proposal', kind: 'trigger-correction', key: 'trigger-correction|nb-noisy', agent: 'builder', note: 'nb-noisy', note_home: 'repo',
      evidence: expect.objectContaining({ na: 3, na_runs: 3, applied: 0, derived: false, na_reasons: ['not this file, run r-1', 'not this file, run r-2', 'not this file, run r-3'] }),
    })]);
    expect(first.proposed[0].id).toMatch(/^up-[0-9a-f]{8}$/);
    expect(first.open).toBe(1);
    expect(queueFile().startsWith(root)).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    // not proposed twice while open
    expect(pass().proposed).toEqual([]);
    expect(openProposals(root)).toHaveLength(1);
    expect(upkeepDoctorRows(root)).toEqual([{ name: 'Upkeep', status: 'info', message: expect.stringMatching(/^1 proposal about notes wait for a ruling \(trigger-correction 1\); oldest 2026-12-01$/), fix: 'paradigm upkeep (at a terminal)' }]);
    expect(fs.readFileSync(upkeepStatusFile(root), 'utf8')).toBe('1\n');
  });

  it('retirement: quiet for 60 days, and a second note with the same context line; never a founder note by a count', async () => {
    note('builder', 'repo', 'nb-stale', { trigger: [T] });
    note('builder', 'repo', 'nb-dup-old', { context: 'When  Reserving Stock', created: '2026-03-01T00:00:00.000Z' });
    note('builder', 'repo', 'nb-dup-new', { context: 'when reserving stock', created: '2026-09-01T00:00:00.000Z' });
    note('builder', 'user', 'nb-dup-founder', { context: 'When the founder says so', provenance: { source: 'founder' }, created: '2026-01-01T00:00:00.000Z' });
    note('builder', 'repo', 'nb-dup-of-founder', { context: 'When the founder says so', created: '2026-10-01T00:00:00.000Z' });
    note('tester', 'repo', 'nb-other-agent', { context: 'when reserving stock' });
    await compile();
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-stale', 'na', run);
    const early = pass().proposed.map((p) => p.key).sort();
    expect(early).toEqual(['retirement|nb-dup-of-founder|duplicate', 'retirement|nb-dup-old|duplicate', 'trigger-correction|nb-stale']);
    expect(openProposals(root).find((p) => p.note === 'nb-dup-old')!.evidence).toMatchObject({ duplicate_of: 'nb-dup-new' });
    expect(openProposals(root).find((p) => p.note === 'nb-dup-of-founder')!.evidence).toMatchObject({ duplicate_of: 'nb-dup-founder' });
    // 61 days later the quiet note is also proposed for retirement
    const later = pass(new Date(clock + 61 * 86_400_000)).proposed;
    expect(later.map((p) => p.key)).toEqual(['retirement|nb-stale|quiet']);
    expect(later[0].evidence).toMatchObject({ reason: 'quiet for 60 days or more' });
  });

  it('body-revision: a failed run that applied exactly one note; two applied notes is confounded and proposes nothing', async () => {
    note('builder', 'repo', 'nb-one', { trigger: [T] });
    note('builder', 'repo', 'nb-two-a', { trigger: [T] });
    note('builder', 'repo', 'nb-two-b', { trigger: [T] });
    await compile();
    const failed = (run: string): void => {
      appendLearningRows('agent-runs', root, [{ timestamp: tick(), run, session: 's', agent_type: 'paradigm:builder', claims: { checked: 2, failed: 1, unchecked: 0 }, blockers: 0, flags: 0 }]);
    };
    use('nb-one', 'applied', 'r-single');
    use('nb-two-a', 'na', 'r-single');
    failed('r-single');
    use('nb-two-a', 'applied', 'r-double');
    use('nb-two-b', 'applied', 'r-double');
    failed('r-double');
    const proposed = pass().proposed;
    expect(proposed).toEqual([expect.objectContaining({ kind: 'body-revision', note: 'nb-one', agent: 'builder', evidence: { strength: 'weak', run: 'r-single', failed_claims: 1, checked_claims: 2, applied_in_run: 1 } })]);
  });

  // @covers $note-upkeep:recurring-flag-becomes-a-proposal
  it('a recurring flag: three times across two sessions becomes one proposal with a prefilled trigger; fewer does not', async () => {
    const e = await env();
    flag('ledger-wrong', 'gate.sh', 'r-1', 'sess-a');
    flag('ledger-wrong', 'gate.sh', 'r-2', 'sess-a');
    flag('tool-missing', 'paradigm_ripple', 'r-3', 'sess-a');
    flag('tool-missing', 'paradigm_ripple', 'r-4', 'sess-a');
    flag('tool-missing', 'paradigm_ripple', 'r-5', 'sess-a');
    const stats = runUpkeepPass(root, e, { now: new Date(clock + 1000) });
    // two of one key; three of another but in one session
    expect(stats.proposed).toEqual([]);
    flag('ledger-wrong', 'gate.sh', 'r-6', 'sess-b');
    flag('ledger-missing', '#orders', 'r-7', 'sess-a');
    flag('ledger-missing', '#orders', 'r-8', 'sess-b');
    flag('ledger-missing', '#Orders', 'r-9', 'sess-b');
    const proposed = runUpkeepPass(root, e, { now: new Date(clock + 1000) }).proposed;
    expect(proposed.map((p) => [p.kind, p.code, p.target, p.prefill])).toEqual([
      ['new-note', 'ledger-missing', '#orders', ['symbol:#orders']],
      ['new-note', 'ledger-wrong', 'gate.sh', ['file:**/gate.sh']],
    ]);
    expect(proposed[1].evidence).toMatchObject({ count: 3, sessions: 2, agents: ['builder'] });
    // the queue holds code, target and counts: never what an agent wrote beside the flag
    expect(fs.readFileSync(queueFile(), 'utf8')).not.toContain('free text an agent wrote');
    expect(runUpkeepPass(root, e, { now: new Date(clock + 2000) }).proposed).toEqual([]);
  });
});

describe('rulings: the only writes', () => {
  const only = (): UpkeepProposal => {
    const open = openProposals(root);
    expect(open).toHaveLength(1);
    return open[0];
  };

  // @covers #upkeep:round-trip seen file
  it('keep: the note is reset, un-quieted, and not proposed again on the same evidence', async () => {
    note('builder', 'repo', 'nb-q', { trigger: [T], trigger_derived: true });
    await compile();
    use('nb-q', 'na', 'r-1');
    use('nb-q', 'na', 'r-2');
    pass();
    expect([...readQuietIds(root)]).toEqual(['nb-q']);
    expect(notesForFile(root, 'builder', T.file)).toEqual([]);
    const result = await applyRuling(root, only(), { action: 'keep' }, await env(), { now: new Date(clock + 120_000) });
    expect(result.ruling).toMatchObject({ type: 'ruling', ruling: 'kept', reset_notes: ['nb-q'] });
    // keeping a derived trigger confirms it
    expect('trigger_derived' in (loadNotebookEntries('builder', root)[0] as object)).toBe(false);
    clock += 180_000;
    expect(pass()).toMatchObject({ proposed: [], open: 0 });
    expect([...readQuietIds(root)]).toEqual([]);
    expect(notesForFile(root, 'builder', T.file).join('\n')).toContain('note nb-q:');
  });

  it('set-trigger goes through the validating writer: a bad one is refused and the proposal stays open', async () => {
    const file = note('builder', 'repo', 'nb-q', { trigger: [T] });
    await compile();
    for (const run of ['r-1', 'r-2', 'r-3']) use('nb-q', 'na', run);
    pass();
    const e = await env();
    await expect(applyRuling(root, only(), { action: 'set-trigger', trigger: ['file:src/nowhere/*.ts'] }, e)).rejects.toBeInstanceOf(NoteWriteError);
    expect(openProposals(root)).toHaveLength(1);
    expect((yaml.load(fs.readFileSync(file, 'utf8')) as any).trigger).toEqual([T]);
    const ok = await applyRuling(root, only(), { action: 'set-trigger', trigger: ['symbol:#orders'] }, e, { now: new Date(clock + 60_000) });
    expect(ok.lines[0]).toMatch(/^ok {5} symbol:#orders/);
    expect((yaml.load(fs.readFileSync(file, 'utf8')) as any).trigger).toEqual([{ symbol: '#orders' }]);
    expect(openProposals(root)).toEqual([]);
    expect(fs.readFileSync(upkeepStatusFile(root), 'utf8')).toBe('0\n');
  });

  it('retire and revise write the entry; a retired note is no longer delivered', async () => {
    const file = note('builder', 'repo', 'nb-dup-old', { trigger: [T], context: 'When reserving', created: '2026-03-01T00:00:00.000Z' });
    note('builder', 'repo', 'nb-dup-new', { trigger: [T], context: 'When reserving', created: '2026-09-01T00:00:00.000Z' });
    await compile();
    pass();
    const e = await env();
    expect(only().note).toBe('nb-dup-old');
    expect(notesForFile(root, 'builder', T.file).filter((l) => /^note \S+:/.test(l))).toHaveLength(2);
    await applyRuling(root, only(), { action: 'retire' }, e);
    expect(yaml.load(fs.readFileSync(file, 'utf8'))).toMatchObject({ retired: true, snippet: 'Body of nb-dup-old.' });
    await compile();
    expect(notesForFile(root, 'builder', T.file).filter((l) => /^note \S+:/.test(l))).toEqual(['note nb-dup-new: When reserving\n  Body of nb-dup-new.']);
    expect(pass().proposed).toEqual([]);
    // a body revision
    appendLearningRows('agent-runs', root, [{ timestamp: tick(), run: 'r-f', session: 's', agent_type: 'paradigm:builder', claims: { checked: 1, failed: 1, unchecked: 0 }, blockers: 0, flags: 0 }]);
    note('builder', 'repo', 'nb-wrong', { trigger: [T], context: 'When shipping' });
    await compile();
    use('nb-wrong', 'applied', 'r-f');
    pass();
    const revised = await applyRuling(root, only(), { action: 'revise', snippet: 'Ship only after the reserve row is committed.' }, e);
    expect(revised.ruling).toMatchObject({ ruling: 'revised', wrote: 'nb-wrong' });
    expect(loadNotebookEntries('builder', root).find((n) => n.id === 'nb-wrong')!.snippet).toBe('Ship only after the reserve row is committed.');
  });

  it('a recurring flag: make a note (seeded, trigger validated), open a task, or dismiss, which mutes the key', async () => {
    const e = await env();
    const raise = (code: string, target: string): void => {
      flag(code, target, `r-${clock}`, 'sess-a');
      flag(code, target, `r-${clock}`, 'sess-a');
      flag(code, target, `r-${clock}`, 'sess-b');
    };
    const run = () => runUpkeepPass(root, e, { now: new Date(clock + 1000) });
    raise('ledger-wrong', 'gate.sh');
    run();
    const made = await applyRuling(root, only(), { action: 'note', agent: 'builder', context: 'When editing the gate script', snippet: 'Regenerate the hooks after any edit.', trigger: only().prefill!, scope: 'project' }, e, { now: new Date((clock += 1000)) });
    expect(made.ruling.ruling).toBe('note');
    const written = loadNotebookEntries('builder', root).find((n) => n.id === made.ruling.wrote)!;
    expect(written).toMatchObject({ trigger: [{ file: '**/gate.sh' }], provenance: { source: 'manual', createdBy: 'upkeep' }, tags: ['from-flag'] });
    // the same three flags do not propose again; three new ones after the ruling do
    expect(run().proposed).toEqual([]);
    raise('ledger-wrong', 'gate.sh');
    expect(run().proposed.map((p) => p.key)).toEqual(['new-note|ledger-wrong|gate.sh']);
    const dismissed = await applyRuling(root, only(), { action: 'dismiss' }, e, { now: new Date((clock += 1000)) });
    expect(dismissed.ruling).toMatchObject({ ruling: 'dismissed', mute: true });
    raise('ledger-wrong', 'gate.sh');
    raise('ledger-wrong', 'gate.sh');
    expect(run().proposed).toEqual([]);
    // fix as a task
    raise('slow', 'vitest');
    run();
    const task = await applyRuling(root, only(), { action: 'task' }, e);
    expect(task.ruling.ruling).toBe('task');
    const tasks = await loadTasks(root, { status: 'open' });
    expect(tasks.map((t) => t.blurb)).toEqual([expect.stringMatching(/^Recurring flag from agent receipts: slow vitest, raised 3 times across 2 sessions/)]);
    // a note from a flag with a trigger that matches nothing is refused
    raise('cannot-observe', 'ui');
    run();
    await expect(applyRuling(root, only(), { action: 'note', agent: 'tester', context: 'When judging a screen', snippet: 'Start the app first.', trigger: ['file:app/**/*.tsx'], scope: 'project' }, e)).rejects.toBeInstanceOf(NoteWriteError);
    expect(openProposals(root)).toHaveLength(1);
  });

  it('refreshUpkeepStatus writes digits only', () => {
    expect(refreshUpkeepStatus(root)).toBe(0);
    expect(fs.readFileSync(upkeepStatusFile(root), 'utf8')).toMatch(/^\d+\n$/);
    expect(readLearningRows('upkeep-queue', root)).toEqual([]);
  });
});
