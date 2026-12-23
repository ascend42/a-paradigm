// @covers #upkeep-command:entry behind cli:upkeep
// #upkeep-command: the one place a proposal about a note is ruled on. No
// terminal: nothing is written, not even the pass. At a terminal the answers
// go through the validating writer. Notes are invented; HOME and
// PARADIGM_LEARNING_HOME are the suite's sandbox.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { upkeepCommand } from './index.js';
import { appendLearningRows, readLearningRows, resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { compileNoteIndex, notesForFile, readQuietIds } from '../../../../paradigm-mcp/src/utils/note-index.js';
import { loadNotebookEntries } from '../../../../paradigm-mcp/src/utils/notebook-loader.js';
import { openProposals, proposeNoteStanding, runUpkeepPass } from '../../../../paradigm-mcp/src/utils/upkeep.js';
import { pathFor } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { provenanceTier, TIER_SEEDED } from '../../../../paradigm-mcp/src/utils/notebook-rank.js';
import { SHELL_TEST_TIMEOUT } from '../../test-shell-utils.js';

let root = '';
let printed: string[] = [];
const FILE = 'src/orders/allocation.ts';

/** Every file under a directory with its mtime and size: "nothing was written". */
function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(`${p} ${fs.statSync(p).size} ${fs.readFileSync(p, 'latin1')}`);
    }
  };
  walk(dir);
  return out.sort().join('\n');
}
function note(id: string, over: Record<string, unknown> = {}): string {
  const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.yaml`);
  fs.writeFileSync(file, JSON.stringify({
    id, context: `When ${id} applies`, snippet: `Body of ${id}.`, provenance: { source: 'manual' }, confidence: 0.5, concepts: [], tags: [],
    created: '2026-06-01T00:00:00.000Z', updated: '2026-06-01T00:00:00.000Z', trigger: [{ file: FILE }], ...over,
  }));
  return file;
}
async function compile(): Promise<void> {
  const aggregation = await aggregateFromDirectory(root);
  compileNoteIndex({ rootDir: root, index: buildSymbolIndex(aggregation), aggregation });
}
function naThrice(id: string): void {
  for (const [i, run] of ['r-1', 'r-2', 'r-3'].entries()) {
    appendLearningRows('note-use', root, [{ timestamp: `2026-12-0${i + 1}T00:00:00.000Z`, run, note: id, agent: 'paradigm:builder', result: 'na', reason: `does not apply here (${run})` }]);
  }
}
/** Answers in order; a question past the end is answered with nothing. */
const answers = (...list: string[]) => {
  const asked: string[] = [];
  return { asked, io: { isTerminal: () => true, ask: async (q: string) => { asked.push(q); return list.shift() ?? ''; } } };
};

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'upkeep-cmd-')));
  fs.mkdirSync(path.join(root, 'src', 'orders'), { recursive: true });
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'project: fixture\n');
  fs.writeFileSync(path.join(root, 'src', 'orders', '.purpose'), 'components:\n  "#orders":\n    description: Order allocation.\n    path: [allocation.ts]\n');
  fs.writeFileSync(path.join(root, FILE), 'export const reserve = () => 1;\n');
  printed = [];
  const capture = ((chunk: string | Uint8Array) => { printed.push(String(chunk)); return true; }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { printed.push(a.join(' ')); });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { printed.push(a.join(' ')); });
  process.exitCode = undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  // a note a test moved to the (sandbox) user home must not reach the next test
  try { fs.rmSync(path.join(pathFor('notebooks', 'user', root), 'builder'), { recursive: true, force: true }); } catch { /* no home */ }
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(process.env.PARADIGM_LEARNING_HOME!, { recursive: true, force: true });
});

describe('paradigm upkeep', () => {
  // @covers $note-upkeep:no-terminal-no-ruling
  it('with no terminal it refuses and writes nothing: no ruling, no proposal, no reduced file, no note', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const file = note('nb-noisy');
    await compile();
    naThrice('nb-noisy');
    const before = [snapshot(root), snapshot(process.env.PARADIGM_LEARNING_HOME!), snapshot(os.homedir())];
    const io = answers('k');
    // the test process has no terminal; the injected `ask` must never be reached
    expect(await upkeepCommand({ root }, { ask: io.io.ask })).toBe(0);
    expect(io.asked).toEqual([]);
    expect(process.exitCode).toBe(1);
    expect(printed.join('\n')).toContain('needs a terminal');
    expect([snapshot(root), snapshot(process.env.PARADIGM_LEARNING_HOME!), snapshot(os.homedir())]).toEqual(before);
    expect(openProposals(root)).toEqual([]);
    expect(fs.existsSync(file)).toBe(true);
  });

  // Checks #classroom-decay caller: `paradigm upkeep` at a terminal (9.0: the sweep runs only when a person starts it)
  // @keeps with no terminal, and for --list and --json, the survival sweep does not run
  it('runs the classroom survival sweep once at a terminal, and never without one or for --list', async () => {
    const decay = await import('../../../../paradigm-mcp/src/utils/decay.js');
    const sweep = vi.spyOn(decay, 'runSurvivalSweep');
    await upkeepCommand({ root }, { isTerminal: () => false });
    await upkeepCommand({ root, list: true });
    await upkeepCommand({ root, json: true });
    expect(sweep).not.toHaveBeenCalled();
    await upkeepCommand({ root }, answers().io);
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(sweep).toHaveBeenCalledWith(root);
  });

  it('--list and --json read the queue and write nothing; --json carries no agent text', async () => {
    note('nb-noisy');
    await compile();
    naThrice('nb-noisy');
    runUpkeepPass(root);
    const before = [snapshot(root), snapshot(process.env.PARADIGM_LEARNING_HOME!)];
    expect(await upkeepCommand({ root, list: true })).toBe(0);
    expect(printed.join('\n')).toMatch(/up-[0-9a-f]{8} {2}trigger-correction {2}nb-noisy/);
    printed = [];
    expect(await upkeepCommand({ root, json: true })).toBe(0);
    const out = printed.join('\n');
    expect(JSON.parse(out).open).toEqual([expect.objectContaining({ kind: 'trigger-correction', note: 'nb-noisy' })]);
    expect(out).not.toContain('does not apply here');
    expect([snapshot(root), snapshot(process.env.PARADIGM_LEARNING_HOME!)]).toEqual(before);
    expect(process.exitCode).toBeUndefined();
  });

  // @covers #upkeep-command:round-trip seen file
  it('at a terminal: shows the note and the evidence; skip leaves the proposal; a new trigger is validated; the ruling is recorded', async () => {
    const file = note('nb-noisy', { context: 'When stock is reserved', snippet: 'Reserve inside the transaction.' });
    await compile();
    naThrice('nb-noisy');
    // skip
    expect(await upkeepCommand({ root }, answers('s').io)).toBe(0);
    const shown = printed.join('\n');
    expect(shown).toContain('trigger-correction: nb-noisy (builder, this repository)');
    expect(shown).toContain('when:    When stock is reserved');
    expect(shown).toContain('body:    Reserve inside the transaction.');
    expect(shown).toContain(`trigger: file:${FILE}`);
    expect(shown).toContain('an agent said na: does not apply here (r-3)');
    expect(openProposals(root)).toHaveLength(1);
    expect([...readQuietIds(root)]).toEqual(['nb-noisy']);
    // a trigger that matches nothing: refused by the writer, the proposal stays
    printed = [];
    expect(await upkeepCommand({ root }, answers('t', 'file:src/nowhere/*.ts').io)).toBe(0);
    expect(printed.join('\n')).toMatch(/refused file:src\/nowhere\/\*\.ts {2}matches no file in this repository/);
    expect(printed.join('\n')).toContain('the proposal stays in the queue');
    expect(openProposals(root)).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).trigger).toEqual([{ file: FILE }]);
    // a good one
    printed = [];
    expect(await upkeepCommand({ root }, answers('t', 'symbol:#orders, medium:record').io)).toBe(1);
    expect(printed.join('\n')).toMatch(/ok {5} symbol:#orders/);
    expect(loadNotebookEntries('builder', root)[0].trigger).toEqual([{ symbol: '#orders' }, { medium: 'record' }]);
    expect(openProposals(root)).toEqual([]);
    expect(readLearningRows<Record<string, unknown>>('upkeep-queue', root).filter((r) => r.type === 'ruling')).toEqual([
      expect.objectContaining({ ruling: 'trigger-set', key: 'trigger-correction|nb-noisy', reset_notes: ['nb-noisy'], wrote: 'nb-noisy', home: 'user' }),
    ]);
    // ruled: the next run has nothing, and the note is no longer quiet
    printed = [];
    expect(await upkeepCommand({ root }, answers().io)).toBe(0);
    expect(printed.join('\n')).toContain('No proposal waits for a ruling.');
    expect([...readQuietIds(root)]).toEqual([]);
  });

  it('accepting a held note that asked for the home MOVES it there through the validating writer; a trigger that does not hold moves nothing', async () => {
    // what the MCP add tool leaves for `scope: global` with a trigger: an untriggered project note and one proposal
    const file = note('nb-held', { context: 'When stock is reserved', snippet: 'Reserve inside the transaction.', trigger: undefined, provenance: { source: 'manual', createdBy: 'builder' } });
    proposeNoteStanding(root, { agent: 'builder', note: 'nb-held', scope: 'global', trigger: [`file:${FILE}`] });
    const homeDir = path.join(pathFor('notebooks', 'user', root), 'builder');
    const inHome = (): string[] => (fs.existsSync(homeDir) ? fs.readdirSync(homeDir) : []);

    // a trigger that matches nothing: refused by the writer, nothing moved, the proposal stays
    const bad = answers('t', 'file:src/nowhere/*.ts');
    expect(await upkeepCommand({ root }, bad.io)).toBe(0);
    expect(bad.asked[0]).toContain('move it to your home');
    expect(printed.join('\n')).toContain('the proposal stays in the queue');
    expect(fs.existsSync(file)).toBe(true);
    expect(inHome()).toEqual([]);
    expect(openProposals(root)).toHaveLength(1);

    // accepted with the trigger it asked for (an empty answer takes the prefill)
    printed = [];
    expect(await upkeepCommand({ root }, answers('t', '').io)).toBe(1);
    const shown = printed.join('\n');
    expect(shown).toMatch(/ok {5} file:src\/orders\/allocation\.ts/);
    expect(shown).toContain('moved to your home (delivered in every project) as ');
    expect(shown).not.toContain('paradigm teach --home user');
    expect(fs.existsSync(file)).toBe(false); // gone from the repository
    expect(loadNotebookEntries('builder', root).filter((e) => e.readFrom === 'project')).toEqual([]);
    expect(inHome()).toHaveLength(1);
    const moved = loadNotebookEntries('builder', root)[0];
    expect(moved).toMatchObject({ context: 'When stock is reserved', snippet: 'Reserve inside the transaction.', trigger: [{ file: FILE }], home_source: 'explicit' });
    // still an agent's note: accepted is not the same as written by a person
    expect(moved.provenance).toMatchObject({ source: 'manual', createdBy: 'builder' });
    expect(provenanceTier(moved)).toBe(TIER_SEEDED);
    expect(openProposals(root)).toEqual([]);
    expect(readLearningRows<Record<string, unknown>>('upkeep-queue', root).filter((r) => r.type === 'ruling')).toEqual([
      expect.objectContaining({ ruling: 'trigger-set', wrote: moved.id, reset_notes: [moved.id] }),
    ]);
  });

  it('keeping a held home note leaves it in the repository, untriggered', async () => {
    const file = note('nb-held-2', { trigger: undefined });
    proposeNoteStanding(root, { agent: 'builder', note: 'nb-held-2', scope: 'global', trigger: [`file:${FILE}`] });
    expect(await upkeepCommand({ root }, answers('k').io)).toBe(1);
    expect(fs.existsSync(file)).toBe(true);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).trigger).toBeUndefined();
    expect(fs.existsSync(path.join(pathFor('notebooks', 'user', root), 'builder'))).toBe(false);
  });

  it('a body revision raised from one failed run is shown as weak evidence, in words, before the numbers', async () => {
    note('nb-one');
    await compile();
    appendLearningRows('agent-runs', root, [{ timestamp: '2026-12-10T00:00:00.000Z', run: 'r-fail', agent_type: 'paradigm:builder', event: 'subagent-stop', claims: { checked: 2, held: 1, located: 0, failed: 1, unverifiable: 0 } }]);
    appendLearningRows('note-use', root, [{ timestamp: '2026-12-10T00:00:00.000Z', run: 'r-fail', note: 'nb-one', agent: 'paradigm:builder', result: 'applied' }]);
    const a = answers('s');
    await upkeepCommand({ root }, a.io);
    const text = printed.join('\n');
    expect(text).toContain('body-revision: nb-one');
    expect(text).toContain('weak evidence: a run that applied only this note had a failed receipt claim: this does not show the note is wrong');
    expect(text.indexOf('weak evidence')).toBeLessThan(text.indexOf('failed_claims 1'));
    expect(text).not.toMatch(/strength weak/);
  });

  it('retire, and an answer that is not offered counts as skip', async () => {
    const file = note('nb-noisy');
    await compile();
    naThrice('nb-noisy');
    // `d` (dismiss) is offered for a flag, not for a note
    expect(await upkeepCommand({ root }, answers('d').io)).toBe(0);
    expect(await upkeepCommand({ root }, answers('yes please').io)).toBe(0);
    expect(openProposals(root)).toHaveLength(1);
    expect(await upkeepCommand({ root }, answers('r').io)).toBe(1);
    expect(JSON.parse(JSON.stringify(loadNotebookEntries('builder', root)[0]))).toMatchObject({ retired: true });
    expect(fs.readFileSync(file, 'utf8')).toContain('retired: true');
    await compile();
    expect(notesForFile(root, 'builder', FILE)).toEqual([]);
  });
});
