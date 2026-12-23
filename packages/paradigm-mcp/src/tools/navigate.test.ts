// @covers #NavigateTools:round-trip seen output
/**
 * paradigm_navigate, intent "find", with a FILE as the target
 * (Paradigm 9.0 phase 1 closing measurement, finding J).
 *
 * The tester agent asked `paradigm_navigate({ intent: "find", target:
 * "src/inventory/stock.ts" })` in a project where a component names that file
 * with `path:`, and got `paths: []`, then flagged the tool as missing. Cause:
 * a target that is not a symbol was matched against symbol NAMES only, never
 * against the tree or the paths the components declare.
 *
 * The fixture is the shape of the measurement's project (stockroom).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { handleNavigateTool } from './navigate.js';
import { loadProjectContext } from '../utils/index-loader.js';
import { toolCache } from '../utils/tool-cache.js';

let root: string;

function write(rel: string, body: string): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
}

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'navigate-find-')));
  write('.paradigm/config.yaml', 'version: "1.0"\nproject: stockroom\n');
  write('src/inventory/.purpose', [
    'version: 2.0.0',
    'components:',
    '  stock-levels:',
    '    description: Units on hand per sku; receive and remove.',
    '    path: stock.ts',
    '  level-store:',
    '    description: The map of levels, keyed by the catalog spelling of the sku.',
    '    path: levels.ts',
    '',
  ].join('\n'));
  write('src/inventory/stock.ts', "import { readLevel } from './levels.ts';\nexport const onHand = (sku: string) => readLevel(sku);\n");
  write('src/inventory/levels.ts', 'export const readLevel = (_sku: string) => 0;\n');
  write('src/inventory/notes.ts', 'export const note = 1;\n'); // in the folder, named by no component
  write('src/catalog/.purpose', 'version: 2.0.0\ncomponents:\n  product-lookup:\n    description: findProduct folds sku case.\n    path: lookup.ts\n');
  write('src/catalog/lookup.ts', 'export const findProduct = (sku: string) => ({ sku });\n');
  write('scripts/seed.ts', 'export {};\n'); // covered by no .purpose
  spawnSync('git', ['init', '-q'], { cwd: root });
  toolCache.clear();
});

afterEach(() => {
  toolCache.clear();
  fs.rmSync(root, { recursive: true, force: true });
});

async function find(target: string, extra: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const ctx = await loadProjectContext(root);
  const res = await handleNavigateTool('paradigm_navigate', { intent: 'find', target, ...extra }, ctx);
  expect(res.handled).toBe(true);
  return JSON.parse(res.text);
}

describe('paradigm_navigate find, with a path', () => {
  // @covers #NavigateTools:entry behind mcp:paradigm_navigate
  // @covers #NavigateTools:find-with-a-file-path
  it('the measured call: a file a component names with `path:` is found, with its owner and its .purpose', async () => {
    const r = await find('src/inventory/stock.ts');
    expect(r.paths).toEqual(['src/inventory/stock.ts']); // was []
    expect(r.symbols).toEqual(['#stock-levels']);
    expect(r.purpose).toBe('src/inventory/.purpose');
    expect(r.suggested_order).toEqual(['src/inventory/.purpose', 'src/inventory/stock.ts']);
    expect(r.explanation).toBe('src/inventory/stock.ts is a file of this project, owned by #stock-levels (declared in src/inventory/.purpose)');
    expect(r.note).toBeUndefined();
    expect(r.recovery).toBeUndefined();
  });

  it('the same file given as an absolute path, or with backslashes', async () => {
    expect((await find(path.join(root, 'src', 'inventory', 'stock.ts'))).paths).toEqual(['src/inventory/stock.ts']);
    expect((await find('src\\inventory\\stock.ts')).symbols).toEqual(['#stock-levels']);
  });

  it('a file no component names is still found, with the .purpose that covers its folder', async () => {
    const r = await find('src/inventory/notes.ts');
    expect(r.paths).toEqual(['src/inventory/notes.ts']);
    expect(r.symbols).toEqual([]);
    expect(r.purpose).toBe('src/inventory/.purpose');
    expect(r.explanation).toContain('no component names it (the nearest .purpose is src/inventory/.purpose)');
  });

  it('a file outside every .purpose is found and says nothing covers it', async () => {
    const r = await find('scripts/seed.ts');
    expect(r.paths).toEqual(['scripts/seed.ts']);
    expect(r.purpose).toBeUndefined();
    expect(r.explanation).toContain('no .purpose covers it');
  });

  it('a folder gives the owners of the files in it', async () => {
    const r = await find('src/inventory');
    expect(r.paths).toEqual(['src/inventory/']);
    expect(r.symbols).toEqual(['#level-store', '#stock-levels']);
    expect(r.purpose).toBe('src/inventory/.purpose');
  });

  it('concise drops the skip list and keeps the answer', async () => {
    const r = await find('src/inventory/stock.ts', { response_format: 'concise' });
    expect(r.paths).toEqual(['src/inventory/stock.ts']);
    expect(r.skip).toBeUndefined();
  });

  // @covers #NavigateTools:find-with-a-file-path
  it('a path that is not there, or outside the project, is not invented: the symbol search answers as before', async () => {
    const gone = await find('src/inventory/missing.ts');
    expect(gone.paths).toEqual([]);
    expect(gone.note).toBe('No paths found.');
    const outside = await find('../outside.ts');
    expect(outside.paths).toEqual([]);
  });

  it('a symbol is still a symbol: by prefix and by bare name', async () => {
    const bySymbol = await find('#stock-levels');
    expect(bySymbol.symbols).toEqual(['#stock-levels']);
    expect(bySymbol.paths.length).toBeGreaterThan(0);
    const byName = await find('stock-levels');
    expect(byName.symbols).toEqual(['#stock-levels']);
  });
});
