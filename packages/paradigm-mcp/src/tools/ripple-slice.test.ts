/**
 * paradigm_ripple answers with the ledger slice (#ledger-slice): no
 * description by default, edges derived from imports, an honest "unknown"
 * when nothing is recorded or derived, and never the word "safe".
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { handleRippleTool } from './ripple.js';
import { buildLedgerSlice } from '../utils/ledger-slice.js';
import { loadProjectContext, flushStaticRebuilds } from '../utils/index-loader.js';

let root: string;

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ripple-slice-'));
  write('.paradigm/config.yaml', 'version: 2.0.0\nproject:\n  name: slice\n');
  write('src/store.ts', 'export const store = 1;\n');
  write('src/view.ts', "import { store } from './store.js';\nexport const view = store;\n");
  write('src/lonely.ts', 'export const lonely = 1;\n');
  write('src/helper.ts', "import { store } from './store.js';\nexport const helper = store;\n");
  write('scripts/run.sh', 'echo run\n');
  write(
    'src/.purpose',
    [
      'version: "2.0"',
      'components:',
      '  store:',
      '    description: The store. A long description that a ripple answer must not carry.',
      '    path: store.ts',
      '    traps:',
      '      - The view reads the store at import time.',
      '    checks:',
      '      - npx vitest run src/store.test.ts',
      // An entry written before traps and checks existed: it loads, and its tests stand in for checks.
      '  view:',
      '    description: The view.',
      '    path: view.ts',
      '    tests: [src/view.test.ts]',
      '  lonely:',
      '    description: Nothing imports this.',
      '    path: lonely.ts',
      '  orphan:',
      '    description: Names no file and nothing names it.',
      '  runner:',
      '    description: A shell script.',
      '    path: scripts/run.sh',
      '',
    ].join('\n'),
  );
});

afterEach(async () => {
  await flushStaticRebuilds();
  fs.rmSync(root, { recursive: true, force: true });
});

async function ripple(args: Record<string, unknown>): Promise<{ text: string; json: any }> {
  const ctx = await loadProjectContext(root);
  const { text } = await handleRippleTool('paradigm_ripple', args, ctx);
  return { text, json: JSON.parse(text) };
}

describe('paradigm_ripple ledger slice', () => {
  it('returns derived edges, importers, traps and checks, and no description unless asked', async () => {
    const { text, json } = await ripple({ symbol: '#store' });
    expect(json.description).toBeUndefined();
    expect(text).not.toContain('long description');
    expect(json.recommendation).toBeUndefined();
    expect(json.edgeStatus).toBe('derived');
    expect(json.files).toEqual(['src/store.ts']);
    expect(json.analysis.directlyAffected).toEqual([
      { symbol: '#view', type: 'component', via: 'import' },
      { symbol: 'scope:src', type: 'scope', via: 'import' }, // helper.ts: no component names it
    ]);
    expect(json.analysis.importers).toEqual({ count: 2, files: ['src/helper.ts', 'src/view.ts'] });
    expect(json.traps).toEqual(['The view reads the store at import time.']);
    expect(json.checks).toEqual(['npx vitest run src/store.test.ts']);
    expect(json.summary.directCount).toBe(2);

    const withDescription = await ripple({ symbol: '#store', includeDescription: true });
    expect(withDescription.json.description).toContain('long description');

    const view = await ripple({ symbol: '#view' });
    expect(view.json.traps).toEqual([]);
    expect(view.json.checks).toEqual(['src/view.test.ts']);
    expect(view.json.checksFrom).toBe('tests');
    expect(view.json.analysis.dependsOn).toEqual([{ symbol: '#store', type: 'component', via: 'import' }]);
  });

  it('says "unknown" with a reason when no edge is recorded or derived, and states a zero count as a fact', async () => {
    const orphan = await ripple({ symbol: '#orphan' });
    expect(orphan.json.edgeStatus).toBe('none');
    expect(orphan.json.impact).toBe('unknown');
    expect(orphan.json.reviewScope).toEqual([
      'No edges recorded for this symbol and none derived (`no-owned-files`). This is not evidence that nothing depends on it. Search for usages before changing its interface.',
    ]);

    const runner = await ripple({ symbol: '#runner' });
    expect(runner.json.edgeReason).toBe('language-not-scanned');
    expect(runner.json.impact).toBe('unknown');

    const lonely = await ripple({ symbol: '#lonely' });
    expect(lonely.json.edgeStatus).toBe('derived');
    expect(lonely.json.impact).toBe('low');
    expect(lonely.json.reviewScope).toEqual(['0 importers among 4 scanned TS/JS files; no dependents recorded']);

    for (const answer of [orphan, runner, lonely, await ripple({ symbol: '#store' })]) {
      expect(answer.text).not.toMatch(/\bsafe\b/i);
    }
  });

  it('concise is { symbol, edgeStatus, impact, summary }', async () => {
    const { json } = await ripple({ symbol: '#store', response_format: 'concise' });
    expect(Object.keys(json)).toEqual(['symbol', 'edgeStatus', 'impact', 'summary']);
    expect(json.summary.directCount).toBe(2);
    expect(json.summary.indirectCount).toBe(0);
  });

  it('builds a slice for a file, and reports import-edges-not-built when the scan is absent', async () => {
    const ctx = await loadProjectContext(root);
    const before = buildLedgerSlice(ctx, { symbol: '#store' }, { buildEdges: false });
    expect(before.ok && before.slice.edgeReason).toBe('import-edges-not-built');
    expect(before.ok && before.slice.impact).toBe('unknown');
    expect(fs.existsSync(path.join(root, '.paradigm/import-edges.json'))).toBe(false);

    const owned = buildLedgerSlice(ctx, { file: path.join(root, 'src/store.ts') });
    expect(owned.ok && owned.slice.symbol).toBe('#store');
    expect(owned.ok && owned.slice.analysis.importers.count).toBe(2);
    expect(owned.ok && owned.slice.traps).toHaveLength(1);
    expect(fs.existsSync(path.join(root, '.paradigm/import-edges.json'))).toBe(true); // built on the first request

    const unowned = buildLedgerSlice(ctx, { file: 'src/helper.ts' });
    expect(unowned.ok && unowned.slice.symbol).toBe('scope:src');
    expect(unowned.ok && unowned.slice.type).toBe('scope');
    expect(unowned.ok && unowned.slice.analysis.dependsOn).toEqual([{ symbol: '#store', type: 'component', via: 'import' }]);

    expect(buildLedgerSlice(ctx, { file: '../outside.ts' }).ok).toBe(false);
  });
});
