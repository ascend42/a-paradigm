// @covers #internal-commands:entry behind cli:notebook
// `paradigm notebook add` and `paradigm notebook triggers --propose`: the CLI
// side of the one validating writer and of the dry-run trigger report.
import { readLearningRows } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { MINE_PROVENANCE, notebookAddCommand, notebookTriggerCommand, notebookTriggersCommand } from './triggers.js';
import { loadNotebookEntries } from '../../../../paradigm-mcp/src/utils/notebook-loader.js';
import { provenanceTier, TIER_FOUNDER } from '../../../../paradigm-mcp/src/utils/notebook-rank.js';
import { resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { handleNotebookTool } from '../../../../paradigm-mcp/src/tools/notebooks.js';
import { noteEnv } from './triggers.js';
import { isStandingProposal, openProposals } from '../../../../paradigm-mcp/src/utils/upkeep.js';

let root = '';
let printed: string[] = [];
const out = (): string => printed.join('\n');

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'notebook-add-')));
  fs.mkdirSync(path.join(root, 'src', 'orders'), { recursive: true });
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'project: fixture\n');
  fs.writeFileSync(path.join(root, 'src', 'orders', '.purpose'), 'components:\n  "#orders":\n    description: Order allocation.\n    path: [allocation.ts]\n');
  fs.writeFileSync(path.join(root, 'src', 'orders', 'allocation.ts'), 'export const reserve = () => 1;\n');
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
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(path.join(os.homedir(), '.paradigm', 'notebooks'), { recursive: true, force: true });
});

describe('paradigm notebook add', () => {
  // @covers #notebook-trigger-commands:round-trip seen file
  it('writes a triggered note and prints what each trigger item matched', async () => {
    expect(await notebookAddCommand('builder', { root, context: 'When changing how stock is reserved', snippet: 'Reserve inside the order transaction.', trigger: ['file:src/orders/*.ts', 'symbol:#orders'], concept: ['allocation'] }, { isTerminal: () => true })).toBe(true);
    expect(out()).toMatch(/ok {5} file:src\/orders\/\*\.ts {2}matches 1 file: src\/orders\/allocation\.ts/);
    expect(out()).toMatch(/ok {5} symbol:#orders {2}component #orders/);
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    const stored = yaml.load(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')) as Record<string, unknown>;
    expect(stored).toMatchObject({ trigger: [{ file: 'src/orders/*.ts' }, { symbol: '#orders' }], provenance: { source: 'manual' } });
    expect('appliedCount' in stored).toBe(false);
    expect(process.exitCode).toBeUndefined();
  });

  it('away from a terminal a trigger or the home is not granted: the note is stored untriggered in the project, one proposal is queued, and the output says so', async () => {
    const pipe = { isTerminal: () => false };
    const homeDir = path.join(os.homedir(), '.paradigm', 'notebooks');
    // a trigger
    expect(await notebookAddCommand('builder', { root, context: 'When changing how stock is reserved', snippet: 'Reserve inside the order transaction.', trigger: ['file:src/orders/*.ts'] }, pipe)).toBe(true);
    expect(out()).toMatch(/ok {5} file:src\/orders\/\*\.ts/);
    expect(out()).toContain('this command was not run at a terminal');
    expect(out()).toContain('stored in this project with NO trigger');
    expect(out()).toContain('A person accepts or dismisses it at a terminal: paradigm upkeep');
    // the queued proposal records where it really came from
    expect(readLearningRows<{ evidence?: { from?: string } }>('upkeep-queue', root).map((r) => r.evidence?.from)).toEqual(['cli-add']);
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    const first = yaml.load(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')) as Record<string, unknown>;
    expect(first.trigger).toBeUndefined();
    expect(first.provenance).toMatchObject({ source: 'manual' });
    // the home, with a trigger that holds only for a home note
    expect(await notebookAddCommand('designer', { root, global: true, json: true, context: 'When laying out a list', snippet: 'Group by rule and spacing before boxes.', trigger: ['file:**/*.svelte'] }, pipe)).toBe(true);
    expect(fs.existsSync(homeDir)).toBe(false);
    expect(fs.readdirSync(path.join(root, '.paradigm', 'notebooks', 'designer'))).toHaveLength(1);
    const queued = openProposals(root);
    expect(queued.map((p) => [p.kind, p.agent, p.evidence?.proposed_scope, p.prefill])).toEqual([
      ['new-note', 'builder', 'project', ['file:src/orders/*.ts']],
      ['new-note', 'designer', 'global', ['file:**/*.svelte']],
    ]);
    expect(queued.every(isStandingProposal)).toBe(true);
    // a trigger that matches nothing is refused there too, and nothing is written or queued
    expect(await notebookAddCommand('builder', { root, context: 'When x', snippet: 'Do y.', trigger: ['file:lib/**/*.go'] }, pipe)).toBe(false);
    expect(fs.readdirSync(dir)).toHaveLength(1);
    expect(openProposals(root)).toHaveLength(2);
    // a plain project note with no trigger needs no terminal
    process.exitCode = undefined;
    expect(await notebookAddCommand('builder', { root, context: 'When y', snippet: 'Do z.' }, pipe)).toBe(true);
    expect(openProposals(root)).toHaveLength(2);
  });

  it('refuses a trigger that matches nothing, says why, sets the exit code and writes nothing', async () => {
    expect(await notebookAddCommand('builder', { root, context: 'When x', snippet: 'Do y.', trigger: ['file:lib/**/*.go', 'situation:someday'] })).toBe(false);
    expect(out()).toMatch(/refused file:lib\/\*\*\/\*\.go {2}matches no file in this repository/);
    expect(out()).toMatch(/refused situation:someday {2}not a work situation/);
    expect(process.exitCode).toBe(1);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
    process.exitCode = undefined;
    expect(await notebookAddCommand('builder', { root, snippet: 'No context.' })).toBe(false);
    expect(process.exitCode).toBe(1);
  });

  it('--global writes to the home, where an extension class needs no match here', async () => {
    expect(await notebookAddCommand('designer', { root, global: true, context: 'When laying out a list', snippet: 'Group by rule and spacing before boxes.', trigger: ['file:**/*.svelte'] }, { isTerminal: () => true })).toBe(true);
    expect(fs.readdirSync(path.join(os.homedir(), '.paradigm', 'notebooks', 'designer'))).toHaveLength(1);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
  });

  it('--mine at a terminal writes a founder-tier note to the home only: delivered first, never made quiet', async () => {
    expect(await notebookAddCommand('builder', { root, mine: true, context: 'When changing how stock is reserved', snippet: 'Ask me before changing the reserve order.', trigger: ['medium:program'] }, { isTerminal: () => true })).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
    const dir = path.join(os.homedir(), '.paradigm', 'notebooks', 'builder');
    const stored = yaml.load(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')) as Record<string, unknown>;
    expect(stored.provenance).toEqual(MINE_PROVENANCE);
    expect(stored.tags).toContain('human-taught');
    // what the rank reads: founder for the file in the home, never for the same words in a project file
    const loaded = loadNotebookEntries('builder', root).find((e) => e.id === stored.id)!;
    expect(provenanceTier(loaded)).toEqual(TIER_FOUNDER);
    expect(provenanceTier({ ...loaded, readFrom: 'project' })).not.toEqual(TIER_FOUNDER);
    expect(out()).toContain('Your own note');
  });

  it('--mine with no terminal is refused and writes nothing, so an agent cannot mint the tier', async () => {
    expect(await notebookAddCommand('builder', { root, mine: true, context: 'When x', snippet: 'Do y.' }, { isTerminal: () => false })).toBe(false);
    expect(out()).toMatch(/needs a terminal/);
    expect(process.exitCode).toBe(1);
    expect(fs.existsSync(path.join(os.homedir(), '.paradigm', 'notebooks'))).toBe(false);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
    // the MCP tool has no such argument: `mine` or a founder provenance passed to it still writes `manual`
    const env = await noteEnv(root);
    await handleNotebookTool('paradigm_notebook_add', { agentId: 'tester', context: 'When z', snippet: 'Do w.', concepts: ['z'], scope: 'project', mine: true, provenance: { source: 'founder' } }, { rootDir: root, index: env.index } as never);
    const tdir = path.join(root, '.paradigm', 'notebooks', 'tester');
    for (const f of fs.existsSync(tdir) ? fs.readdirSync(tdir) : []) {
      expect((yaml.load(fs.readFileSync(path.join(tdir, f), 'utf8')) as { provenance?: { source?: string } }).provenance?.source).not.toBe('founder');
    }
  });

  it('a note for an agent off the default roster is written, and both writers say it is not handed over', async () => {
    const SAYS = 'written; not handed over: only builder, tester, reviewer, security, designer, architect receive notes in 9.0';
    expect(await notebookAddCommand('advocate', { root, context: 'When arguing the other side', snippet: 'Name the cost first.', trigger: ['file:src/orders/*.ts'] }, { isTerminal: () => true })).toBe(true);
    expect(out()).toContain(SAYS);
    expect(out()).not.toContain('It is handed over after the next');
    printed = [];
    expect(await notebookAddCommand('builder', { root, context: 'When reserving', snippet: 'Reserve first.', trigger: ['file:src/orders/*.ts'] }, { isTerminal: () => true })).toBe(true);
    expect(out()).not.toContain('not handed over');
    const env = await noteEnv(root);
    const viaTool = JSON.parse((await handleNotebookTool('paradigm_notebook_add', { agentId: 'advocate', context: 'When z', snippet: 'Do w.', concepts: ['z'], scope: 'project' }, { rootDir: root, index: env.index } as never)).text);
    expect(viaTool.trigger).toContain(SAYS);
  });

  it('the MCP tool is the same writer: the same acceptance, the same refusal', async () => {
    const env = await noteEnv(root);
    const ctx = { rootDir: root, index: env.index } as never;
    const ok = JSON.parse((await handleNotebookTool('paradigm_notebook_add', { agentId: 'tester', context: 'When a reserve test fails', snippet: 'Check the transaction first.', concepts: ['reserve'], trigger: ['symbol:#orders'], scope: 'project' }, ctx)).text);
    expect(ok).toMatchObject({ action: 'notebook_add', agentId: 'tester' });
    expect(ok.trigger[0]).toMatch(/^ok {5} symbol:#orders/);
    const bad = JSON.parse((await handleNotebookTool('paradigm_notebook_add', { agentId: 'tester', context: 'When y', snippet: 'Do z.', concepts: ['y'], trigger: ['medium:feelings'], scope: 'project' }, ctx)).text);
    expect(bad).toMatchObject({ written: false, error: 'the note was not written' });
    expect(bad.trigger[0]).toMatch(/^refused medium:feelings/);
    expect(fs.readdirSync(path.join(root, '.paradigm', 'notebooks', 'tester'))).toHaveLength(1);
    // without a trigger the tool still writes, and says the note is untriggered
    const plain = JSON.parse((await handleNotebookTool('paradigm_notebook_add', { agentId: 'tester', context: 'When z', snippet: 'Do w.', concepts: ['z'], scope: 'project' }, ctx)).text);
    expect(plain.trigger[0]).toMatch(/^untriggered/);
  });
});

describe('paradigm notebook trigger', () => {
  const note = (over: Record<string, unknown> = {}) => {
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'nb-builder-plain.yaml');
    fs.writeFileSync(file, yaml.dump({ id: 'nb-builder-plain', context: 'When reserving stock', snippet: 'Reserve inside the order transaction.', provenance: { source: 'manual' }, concepts: ['allocation'], tags: [], trigger_derived: true, created: '2026-03-01T00:00:00.000Z', updated: '2026-03-01T00:00:00.000Z', ...over }));
    return file;
  };

  it('gives an existing untriggered note a trigger, prints what it matched, and keeps the rest of the file', async () => {
    const file = note();
    expect(await notebookTriggerCommand('builder', 'nb-builder-plain', { root, trigger: ['file:src/orders/*.ts'] }, { isTerminal: () => true })).toBe(true);
    expect(out()).toMatch(/ok {5} file:src\/orders\/\*\.ts {2}matches 1 file: src\/orders\/allocation\.ts/);
    const stored = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(stored).toMatchObject({ id: 'nb-builder-plain', trigger: [{ file: 'src/orders/*.ts' }], snippet: 'Reserve inside the order transaction.', concepts: ['allocation'], context: 'When reserving stock' });
    // a trigger a person typed is not a derived one
    expect('trigger_derived' in stored).toBe(false);
    expect(process.exitCode).toBeUndefined();
  });

  it('refuses a trigger that matches nothing, an unknown note and a missing trigger, changing nothing', async () => {
    const file = note();
    const before = fs.readFileSync(file, 'utf8');
    expect(await notebookTriggerCommand('builder', 'nb-builder-plain', { root, trigger: ['file:lib/**/*.go'] }, { isTerminal: () => true })).toBe(false);
    expect(out()).toMatch(/refused file:lib\/\*\*\/\*\.go {2}matches no file in this repository/);
    expect(process.exitCode).toBe(1);
    expect(await notebookTriggerCommand('builder', 'nb-builder-nope', { root, trigger: ['medium:program'] }, { isTerminal: () => true })).toBe(false);
    expect(out()).toMatch(/builder has no note nb-builder-nope/);
    expect(await notebookTriggerCommand('builder', 'nb-builder-plain', { root }, { isTerminal: () => true })).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('--context replaces a context too long for a triggered note, in the same write', async () => {
    const file = note({ context: 'x'.repeat(200) });
    expect(await notebookTriggerCommand('builder', 'nb-builder-plain', { root, trigger: ['symbol:#orders'] }, { isTerminal: () => true })).toBe(false);
    expect(out()).toMatch(/refused context: 200 characters/);
    process.exitCode = undefined;
    expect(await notebookTriggerCommand('builder', 'nb-builder-plain', { root, trigger: ['symbol:#orders'], context: 'When changing how stock is reserved' }, { isTerminal: () => true })).toBe(true);
    expect(yaml.load(fs.readFileSync(file, 'utf8'))).toMatchObject({ context: 'When changing how stock is reserved', trigger: [{ symbol: '#orders' }] });
  });
});

describe('paradigm notebook triggers --propose', () => {
  it('reports ids and proposed triggers, never note text, and writes nothing', async () => {
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'nb-builder-named.yaml');
    fs.writeFileSync(file, yaml.dump({ id: 'nb-builder-named', context: 'When reserving', snippet: 'The zq-private-words are in src/orders/allocation.ts.', provenance: { source: 'manual' }, confidence: 0.9, concepts: [], tags: [], created: '2026-03-01T00:00:00.000Z', updated: '2026-03-01T00:00:00.000Z' }));
    fs.writeFileSync(path.join(dir, 'nb-builder-vague.yaml'), yaml.dump({ id: 'nb-builder-vague', context: 'When in doubt', snippet: 'Ask.', provenance: { source: 'manual' }, confidence: 0.9, concepts: [], tags: [], created: '2026-03-01T00:00:00.000Z', updated: '2026-03-01T00:00:00.000Z' }));
    const before = fs.readFileSync(file, 'utf8');
    await notebookTriggersCommand({ root, propose: true });
    expect(out()).toContain('2 notes read; 0 already have a trigger; 0 external or retired.');
    expect(out()).toContain('1 could get one (file 1, symbol 0, medium 0); 1 stay untriggered.');
    expect(out()).toContain('nb-builder-named  [repo]  file:src/orders/allocation.ts  (from a path)');
    expect(out()).not.toContain('zq-private-words');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    printed = [];
    await notebookTriggersCommand({ root, propose: true, json: true, agent: ['builder'] });
    expect(JSON.parse(out())).toMatchObject({ agents: ['builder'], read: 2, none: 1, proposals: [{ id: 'nb-builder-named', by: 'path' }] });
    printed = [];
    await notebookTriggersCommand({ root });
    expect(process.exitCode).toBe(1);
  });
  it('`paradigm notebook trigger` away from a terminal changes nothing and queues the request', async () => {
    expect(await notebookAddCommand('builder', { root, context: 'When reserving stock', snippet: 'Reserve first.' }, { isTerminal: () => true })).toBe(true);
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    const file = path.join(dir, fs.readdirSync(dir)[0]);
    const before = fs.readFileSync(file, 'utf8');
    const id = path.basename(file, '.yaml');
    expect(await notebookTriggerCommand('builder', id, { root, trigger: ['file:src/orders/*.ts'] }, { isTerminal: () => false })).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(out()).toContain('needs a terminal');
    const queued = readLearningRows<{ note?: string; evidence?: { from?: string } }>('upkeep-queue', root).filter((r) => r.note === id);
    expect(queued.map((r) => r.evidence?.from)).toEqual(['cli-trigger']);
  });
});
