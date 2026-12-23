// @covers #internal-commands:entry behind cli:notebook
// `paradigm notebook add` and `paradigm notebook triggers --propose`: the CLI
// side of the one validating writer and of the dry-run trigger report.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { notebookAddCommand, notebookTriggersCommand } from './triggers.js';
import { resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { handleNotebookTool } from '../../../../paradigm-mcp/src/tools/notebooks.js';
import { noteEnv } from './triggers.js';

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
    expect(await notebookAddCommand('builder', { root, context: 'When changing how stock is reserved', snippet: 'Reserve inside the order transaction.', trigger: ['file:src/orders/*.ts', 'symbol:#orders'], concept: ['allocation'] })).toBe(true);
    expect(out()).toMatch(/ok {5} file:src\/orders\/\*\.ts {2}matches 1 file: src\/orders\/allocation\.ts/);
    expect(out()).toMatch(/ok {5} symbol:#orders {2}component #orders/);
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    const stored = yaml.load(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')) as Record<string, unknown>;
    expect(stored).toMatchObject({ trigger: [{ file: 'src/orders/*.ts' }, { symbol: '#orders' }], provenance: { source: 'manual' } });
    expect('appliedCount' in stored).toBe(false);
    expect(process.exitCode).toBeUndefined();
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
    expect(await notebookAddCommand('designer', { root, global: true, context: 'When laying out a list', snippet: 'Group by rule and spacing before boxes.', trigger: ['file:**/*.svelte'] })).toBe(true);
    expect(fs.readdirSync(path.join(os.homedir(), '.paradigm', 'notebooks', 'designer'))).toHaveLength(1);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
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
});
