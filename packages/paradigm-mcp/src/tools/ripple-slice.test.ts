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
import { handleCaptainTool } from './captain.js';
import { handlePurposePortalTool, TRAPS_HINT } from './purpose-portal.js';
import { buildLedgerSlice, isTestPath, ledgerImpact, LEDGER_SECOND_HOP_CANDIDATES } from '../utils/ledger-slice.js';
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

  it('calls a TS/JS file the scan does not list not-in-scan, and derives nothing when told not to build', async () => {
    const ctx = await loadProjectContext(root);
    // buildEdges false with no scan on disk: the hook's mode.
    const cold = buildLedgerSlice(ctx, { file: 'src/store.ts' }, { buildEdges: false });
    expect(cold.ok && cold.slice.edgeReason).toBe('import-edges-not-built');
    expect(cold.ok && cold.slice.reviewScope.join(' ')).toContain('paradigm reindex');
    expect(fs.existsSync(path.join(root, '.paradigm/import-edges.json'))).toBe(false);

    buildLedgerSlice(ctx, { symbol: '#store' }); // saves the scan
    write('src/fresh.ts', "import { store } from './store.js';\nexport const fresh = store;\n");
    const fresh = buildLedgerSlice(ctx, { file: 'src/fresh.ts' }, { buildEdges: false });
    expect(fresh.ok && fresh.slice.edgeReason).toBe('not-in-scan');
    expect(fresh.ok && fresh.slice.reviewScope.join(' ')).toContain('paradigm reindex');
    // A file in a language the scan does not read keeps its own reason.
    const shell = buildLedgerSlice(ctx, { file: 'scripts/run.sh' }, { buildEdges: false });
    expect(shell.ok && shell.slice.edgeReason).toBe('language-not-scanned');
  });

  it('merges traps and checks across the owners of one file, and marks a cut importer list', async () => {
    write('src/shared/core.ts', 'export const core = 1;\n');
    for (let i = 0; i < 12; i++) write(`src/users/u${i}.ts`, "import { core } from '../shared/core.js';\n");
    write(
      'src/shared/.purpose',
      [
        'version: "2.0"',
        'components:',
        '  core-a:',
        '    description: A.',
        '    path: core.ts',
        '    traps: ["Trap from A.", "Shared trap."]',
        '    checks: ["npx vitest run a"]',
        '  core-b:',
        '    description: B.',
        '    path: core.ts',
        '    traps: ["Shared trap.", "Trap from B."]',
        '    checks: ["npx vitest run b"]',
        '',
      ].join('\n'),
    );
    const ctx = await loadProjectContext(root);
    const built = buildLedgerSlice(ctx, { file: 'src/shared/core.ts' }, { buildEdges: 'memory' });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.slice.owners).toEqual(['#core-a', '#core-b']);
    expect(built.slice.traps).toEqual(['Trap from A.', 'Shared trap.', 'Trap from B.']);
    expect(built.slice.checks).toEqual(['npx vitest run a', 'npx vitest run b']);
    expect(built.slice.analysis.importers.count).toBe(12);
    expect(built.slice.analysis.importers.files).toHaveLength(10);
    expect(built.slice.analysis.importers.truncated).toBe(true);
    // Co-owners of the file are not each other's dependents.
    expect(built.slice.analysis.directlyAffected.map((d) => d.symbol)).toEqual(['scope:src']);

    const bySymbol = buildLedgerSlice(ctx, { symbol: '#core-a' }, { buildEdges: 'memory' });
    expect(bySymbol.ok && bySymbol.slice.analysis.directlyAffected.map((d) => d.symbol)).toEqual(['scope:src']);
    expect(bySymbol.ok && bySymbol.slice.traps).toEqual(['Trap from A.', 'Shared trap.']);
    // The uncut list carries no marker.
    const small = buildLedgerSlice(ctx, { symbol: '#store' }, { buildEdges: 'memory' });
    expect(small.ok && small.slice.analysis.importers).toEqual({ count: 2, files: ['src/helper.ts', 'src/view.ts'] });
  });

  it('writes no scan when the caller asks for the in-memory mode (paradigm loop)', async () => {
    const ctx = await loadProjectContext(root);
    const { text } = await handleRippleTool('paradigm_ripple', { symbol: '#store' }, ctx, { buildEdges: 'memory' });
    expect(JSON.parse(text).edgeStatus).toBe('derived');
    expect(fs.existsSync(path.join(root, '.paradigm/import-edges.json'))).toBe(false);
  });

  it('gives the test advice for the impact it reports', async () => {
    for (let i = 0; i < 12; i++) {
      write(`src/many/m${i}.ts`, "import { store } from '../store.js';\n");
    }
    write(
      'src/many/.purpose',
      ['version: "2.0"', 'components:', ...Array.from({ length: 12 }, (_, i) => `  m${i}: { description: M, path: m${i}.ts }`), ''].join('\n'),
    );
    const { json } = await ripple({ symbol: '#store' });
    expect(json.impact).toBe('high');
    expect(json.reviewScope).toContain('Consider running full test suite before merging');
    expect(json.summary.directCount).toBe(14);
    expect(Object.keys(json).at(-1)).toBe('reviewScope');
  });

  it('carries the traps of what a file or symbol directly depends on, and omits the field when there are none', async () => {
    const storeTrap = [{ symbol: '#store', traps: ['The view reads the store at import time.'], hops: 1 }];
    const ctx = await loadProjectContext(root);
    // A file a component names, and a file only its folder names: both import store.ts.
    const view = buildLedgerSlice(ctx, { file: 'src/view.ts' }, { buildEdges: 'memory' });
    expect(view.ok && view.slice.traps).toEqual([]);
    expect(view.ok && view.slice.dependencyTraps).toEqual(storeTrap);
    const helper = buildLedgerSlice(ctx, { file: 'src/helper.ts' }, { buildEdges: 'memory' });
    expect(helper.ok && helper.slice.symbol).toBe('scope:src');
    expect(helper.ok && helper.slice.dependencyTraps).toEqual(storeTrap);

    // The ripple answer carries it for the symbol, and no dependency's checks come with it.
    const bySymbol = await ripple({ symbol: '#view' });
    expect(bySymbol.json.dependencyTraps).toEqual(storeTrap);
    expect(bySymbol.json.checks).toEqual(['src/view.test.ts']);

    // Nothing to carry: the key is absent, not empty.
    for (const symbol of ['#store', '#lonely', '#orphan']) {
      expect('dependencyTraps' in (await ripple({ symbol })).json).toBe(false);
    }
    const store = buildLedgerSlice(ctx, { file: 'src/store.ts' }, { buildEdges: 'memory' });
    expect(store.ok && 'dependencyTraps' in store.slice).toBe(false);
  });

  it('caps dependency traps, orders them nearest first, and leaves out folder scopes and repeats', async () => {
    // page.ts imports four named components, one unowned file and a component
    // named only by its folder. Its owner #page also has page2.ts (imports the
    // folder-named one only) and part.ts (imports #far), and records #noted.
    for (const name of ['d1', 'd2', 'd3', 'd4', 'far']) write(`src/deps/${name}.ts`, `export const ${name} = 1;\n`);
    write('src/deps/dir/inner.ts', 'export const inner = 1;\n');
    write('src/deps/noted.ts', 'export const noted = 1;\n');
    write(
      'src/deps/.purpose',
      [
        'version: "2.0"',
        'components:',
        '  d1: { description: D1, path: d1.ts, traps: ["Own trap.", "D1 one.", "D1 two.", "D1 three."] }',
        '  d2: { description: D2, path: d2.ts, traps: ["D1 one.", "D2 one."] }',
        '  d3: { description: D3, path: d3.ts }',
        '  d4: { description: D4, path: d4.ts, traps: ["D4 one."] }',
        '  far: { description: Far, path: far.ts, traps: ["Far one."] }',
        '  folder: { description: Folder, path: dir, traps: ["Folder one."] }',
        '  noted: { description: Noted, path: noted.ts, traps: ["Noted one."] }',
        '',
      ].join('\n'),
    );
    write('src/page/part.ts', "import { far } from '../deps/far.js';\nexport const part = far;\n");
    write('src/page/page2.ts', "import { inner } from '../deps/dir/inner.js';\nexport const page2 = inner;\n");
    write(
      'src/page/.purpose',
      ['version: "2.0"', 'components:', '  page:', '    description: Page.', '    paths: [page.ts, page2.ts, part.ts]', '    components: ["#noted"]', '    traps: ["Own trap."]', ''].join('\n'),
    );
    write(
      'src/page/page.ts',
      ['../helper.js', '../deps/dir/inner.js', '../deps/d1.js', '../deps/d2.js', '../deps/d3.js', '../deps/d4.js']
        .map((from, n) => `import * as m${n} from '${from}';`)
        .join('\n') + '\nexport const page = 1;\n',
    );
    const ctx = await loadProjectContext(root);
    const built = buildLedgerSlice(ctx, { file: 'src/page/page.ts' }, { buildEdges: 'memory' });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.slice.traps).toEqual(['Own trap.']);
    // Named files before the folder-named one; two traps each; "Own trap." and the repeated "D1 one." are not shown twice;
    // #d3 has none and scope:src (helper.ts) is never listed; three dependencies at most, so #folder, #far and #noted wait.
    expect(built.slice.dependencyTraps).toEqual([
      { symbol: '#d1', traps: ['D1 one.', 'D1 two.'], hops: 1 },
      { symbol: '#d2', traps: ['D2 one.'], hops: 1 },
      { symbol: '#d4', traps: ['D4 one.'], hops: 1 },
    ]);
    expect(built.slice.analysis.dependsOn.map((d) => d.symbol)).toContain('scope:src');

    // The file's own import first (here the folder-named one), then what only the owning component depends on.
    const second = buildLedgerSlice(ctx, { file: 'src/page/page2.ts' }, { buildEdges: 'memory' });
    expect(second.ok && second.slice.dependencyTraps).toEqual([
      { symbol: '#folder', traps: ['Folder one.'], hops: 1 },
      { symbol: '#noted', traps: ['Noted one.'], hops: 1 },
      { symbol: '#d1', traps: ['D1 one.', 'D1 two.'], hops: 1 },
    ]);
  });

  describe('second hop', () => {
    // top.ts -> mid.ts -> deep.ts -> abyss.ts, one component each; `traps` says which carry one.
    // near.ts is a second direct import of top.ts when asked for.
    const chain = (traps: Record<string, string[]>, opts: { near?: boolean; extra?: string[] } = {}): void => {
      write('src/chain/abyss.ts', 'export const abyss = 1;\n');
      write('src/chain/deep.ts', "import { abyss } from './abyss.js';\nexport const deep = abyss;\n");
      write('src/chain/mid.ts', "import { deep } from './deep.js';\nexport const mid = deep;\n");
      write('src/chain/near.ts', 'export const near = 1;\n');
      write(
        'src/chain/top.ts',
        ["import { mid } from './mid.js';", ...(opts.near ? ["import { near } from './near.js';"] : []), 'export const top = mid;', ''].join('\n'),
      );
      write(
        'src/chain/.purpose',
        [
          'version: "2.0"',
          'components:',
          ...['top', 'mid', 'deep', 'abyss', 'near'].map(
            (id) => `  ${id}: { description: ${id}, path: ${id}.ts${traps[id] ? `, traps: ${JSON.stringify(traps[id])}` : ''} }`,
          ),
          ...(opts.extra ?? []),
          '',
        ].join('\n'),
      );
    };
    const slice = async (target: { file: string } | { symbol: string }) => {
      const built = buildLedgerSlice(await loadProjectContext(root), target, { buildEdges: 'memory' });
      if (!built.ok) throw new Error(built.reason);
      return built.slice;
    };

    it('reaches the trap of a dependency of a dependency when the direct one has none, for a file and for a symbol', async () => {
      chain({ deep: ['Deep rule.'], abyss: ['Abyss rule.'] });
      const want = [{ symbol: '#deep', traps: ['Deep rule.'], hops: 2, via: '#mid' }];
      // #abyss is three imports from top.ts: never reached, though two slots are free.
      expect((await slice({ file: 'src/chain/top.ts' })).dependencyTraps).toEqual(want);
      expect((await slice({ symbol: '#top' })).dependencyTraps).toEqual(want);
      expect((await ripple({ symbol: '#top' })).json.dependencyTraps).toEqual(want);
      // One hop nearer, #deep is direct and #abyss is the second hop.
      expect((await slice({ file: 'src/chain/mid.ts' })).dependencyTraps).toEqual([
        { symbol: '#deep', traps: ['Deep rule.'], hops: 1 },
        { symbol: '#abyss', traps: ['Abyss rule.'], hops: 2, via: '#deep' },
      ]);
    });

    it('lists direct traps first, and follows a recorded edge as well as an import', async () => {
      // #mid has a trap of its own; #mid2 names no file and records #mid.
      chain(
        { mid: ['Mid rule.'], near: ['Near rule.'], deep: ['Deep rule.', 'Mid rule.'] },
        { near: true },
      );
      fs.appendFileSync(path.join(root, 'src/chain/.purpose'), '  mid2: { description: mid2, components: ["#mid"] }\n');
      const top = await slice({ file: 'src/chain/top.ts' });
      // Both direct dependencies before the second hop; "Mid rule." is not repeated under #deep.
      expect(top.dependencyTraps).toEqual([
        { symbol: '#mid', traps: ['Mid rule.'], hops: 1 },
        { symbol: '#near', traps: ['Near rule.'], hops: 1 },
        { symbol: '#deep', traps: ['Deep rule.'], hops: 2, via: '#mid' },
      ]);
      // A recorded edge leads to the second hop too: #mid2 -> #mid (recorded) -> #deep (import).
      expect((await slice({ symbol: '#mid2' })).dependencyTraps).toEqual([
        { symbol: '#mid', traps: ['Mid rule.'], hops: 1 },
        { symbol: '#deep', traps: ['Deep rule.'], hops: 2, via: '#mid' },
      ]);
    });

    it('holds the caps across both hops and never lists the target, a folder scope or a third hop', async () => {
      // hub.ts imports three components with traps: the second hop is not opened.
      for (const n of [1, 2, 3]) write(`src/caps/a${n}.ts`, "import { far } from './far.js';\nexport const a = far;\n");
      write('src/caps/far.ts', "import { hub } from './hub.js';\nimport { helper } from '../helper.js';\nimport { end } from './end.js';\nexport const far = [hub, helper, end];\n");
      write('src/caps/end.ts', "import { last } from './last.js';\nexport const end = last;\n");
      write('src/caps/last.ts', 'export const last = 1;\n');
      write('src/caps/hub.ts', [1, 2, 3].map((n) => `import * as a${n} from './a${n}.js';`).join('\n') + '\nexport const hub = 1;\n');
      write('src/caps/two.ts', "import * as a1 from './a1.js';\nimport * as a2 from './a2.js';\nexport const two = 1;\n");
      write(
        'src/caps/.purpose',
        [
          'version: "2.0"',
          'components:',
          '  hub: { description: hub, path: hub.ts, traps: ["Hub rule."] }',
          '  two: { description: two, path: two.ts }',
          '  a1: { description: a1, path: a1.ts, traps: ["A1 one.", "A1 two.", "A1 three."] }',
          '  a2: { description: a2, path: a2.ts, traps: ["A2 one."] }',
          '  a3: { description: a3, path: a3.ts, traps: ["A3 one."] }',
          '  far: { description: far, path: far.ts, traps: ["Far one.", "Far two.", "Far three."] }',
          '  end: { description: end, path: end.ts, traps: ["End one."] }',
          '  last: { description: last, path: last.ts, traps: ["Last one."] }',
          '',
        ].join('\n'),
      );
      const hub = await slice({ file: 'src/caps/hub.ts' });
      expect(hub.dependencyTraps).toEqual([
        { symbol: '#a1', traps: ['A1 one.', 'A1 two.'], hops: 1 },
        { symbol: '#a2', traps: ['A2 one.'], hops: 1 },
        { symbol: '#a3', traps: ['A3 one.'], hops: 1 },
      ]);
      // two.ts fills two slots directly; the one left takes #far at two traps, and #end (third hop) waits for ever.
      const two = await slice({ file: 'src/caps/two.ts' });
      expect(two.dependencyTraps).toEqual([
        { symbol: '#a1', traps: ['A1 one.', 'A1 two.'], hops: 1 },
        { symbol: '#a2', traps: ['A2 one.'], hops: 1 },
        { symbol: '#far', traps: ['Far one.', 'Far two.'], hops: 2, via: '#a1' },
      ]);
      // a1.ts: #far direct; its second hop is #hub, scope:src (helper.ts, never listed) and #end. #last is a third hop.
      const a1 = await slice({ file: 'src/caps/a1.ts' });
      expect(a1.dependencyTraps).toEqual([
        { symbol: '#far', traps: ['Far one.', 'Far two.'], hops: 1 },
        { symbol: '#end', traps: ['End one.'], hops: 2, via: '#far' },
        { symbol: '#hub', traps: ['Hub rule.'], hops: 2, via: '#far' },
      ]);
      // far.ts imports hub.ts and hub.ts leads back to #far: the target is never its own dependency.
      const far = await slice({ file: 'src/caps/far.ts' });
      expect(far.dependencyTraps?.map((d) => [d.symbol, d.hops])).toEqual([['#end', 1], ['#hub', 1], ['#last', 2]]);
      expect(JSON.stringify(far.dependencyTraps)).not.toContain('Far one.');
    });

    it('reads at most LEDGER_SECOND_HOP_CANDIDATES second-hop entries', async () => {
      // top.ts -> mid.ts -> 40 components; only the one sorted last has a trap.
      const names = Array.from({ length: 40 }, (_, i) => `w${String(i).padStart(2, '0')}`);
      for (const n of names) write(`src/wide/${n}.ts`, `export const ${n} = 1;\n`);
      write('src/wide/mid.ts', names.map((n) => `import { ${n} } from './${n}.js';`).join('\n') + '\nexport const mid = 1;\n');
      write('src/wide/top.ts', "import { mid } from './mid.js';\nexport const top = mid;\n");
      const purpose = (trapOn: string): string =>
        [
          'version: "2.0"',
          'components:',
          '  wtop: { description: top, path: top.ts }',
          '  wmid: { description: mid, path: mid.ts }',
          ...names.map((n) => `  ${n}: { description: ${n}, path: ${n}.ts${n === trapOn ? ', traps: ["Wide rule."]' : ''} }`),
          '',
        ].join('\n');
      expect(LEDGER_SECOND_HOP_CANDIDATES).toBe(30);
      write('src/wide/.purpose', purpose('w39'));
      expect('dependencyTraps' in (await slice({ file: 'src/wide/top.ts' }))).toBe(false);
      write('src/wide/.purpose', purpose('w29'));
      expect((await slice({ file: 'src/wide/top.ts' })).dependencyTraps).toEqual([{ symbol: '#w29', traps: ['Wide rule.'], hops: 2, via: '#wmid' }]);
    });
  });

  it('sets impact from direct component dependents and flows, not from folders, tests or indirect counts', async () => {
    // hub.ts: imported by `leaves` components, by 12 files only their folder names, and by 12 test files.
    const fixture = (leaves: number, flow: boolean): void => {
      write('src/hub/hub.ts', 'export const hub = 1;\n');
      for (let i = 0; i < 12; i++) {
        write(`src/loose/l${i}.ts`, "import { hub } from '../hub/hub.js';\n");
        write(`src/hub/tests/t${i}.test.ts`, "import { hub } from '../hub.js';\n");
      }
      for (let i = 0; i < leaves; i++) write(`src/leaves/leaf${i}.ts`, "import { hub } from '../hub/hub.js';\nexport const leaf = hub;\n");
      // Each leaf has its own dependent, so the hub's indirect count grows with them.
      for (let i = 0; i < leaves; i++) write(`src/leaves/user${i}.ts`, `import { leaf } from './leaf${i}.js';\n`);
      write(
        'src/leaves/.purpose',
        [
          'version: "2.0"',
          'components:',
          ...Array.from({ length: leaves }, (_, i) => `  leaf${i}: { description: Leaf, path: leaf${i}.ts }`),
          ...Array.from({ length: leaves }, (_, i) => `  user${i}: { description: User, path: user${i}.ts }`),
          ...(leaves === 0 ? ['  none: { description: None }'] : []),
          '',
        ].join('\n'),
      );
      write(
        'src/hub/.purpose',
        [
          'version: "2.0"',
          'components:',
          '  hub: { description: Hub, path: hub.ts }',
          // Its test folder is a component too: test files are not what breaks.
          '  hub-tests: { description: Hub tests, path: tests }',
          ...(flow ? ['flows:', '  hub-flow:', '    description: A flow through the hub.', '    components: ["#hub"]'] : []),
          '',
        ].join('\n'),
      );
    };
    const impactOf = async (leaves: number, flow = false): Promise<any> => {
      fixture(leaves, flow);
      const { json } = await ripple({ symbol: '#hub' });
      await flushStaticRebuilds();
      fs.rmSync(path.join(root, '.paradigm/import-edges.json'), { force: true });
      fs.rmSync(path.join(root, 'src/leaves'), { recursive: true, force: true });
      return json;
    };

    const none = await impactOf(0);
    expect(none.summary.directCount).toBe(2); // scope:src and #hub-tests
    expect(none.summary.componentDependents).toBe(0);
    expect(none.analysis.importers.count).toBe(24);
    expect(none.impact).toBe('low');

    const four = await impactOf(4);
    expect(four.summary.componentDependents).toBe(4);
    expect(four.summary.indirectCount).toBe(4);
    expect(four.impact).toBe('low');
    expect((await impactOf(5)).impact).toBe('medium');
    expect((await impactOf(7)).impact).toBe('medium');
    const eight = await impactOf(8);
    expect(eight.impact).toBe('high');
    expect(eight.reviewScope).toContain('Consider running full test suite before merging');

    // A flow among the dependents: at least medium, and never high on its own.
    expect((await impactOf(0, true)).impact).toBe('medium');
    expect((await impactOf(5, true)).impact).toBe('medium');

    // The rule itself: unknown stays unknown, and heavy flow use lifts one level only.
    expect(ledgerImpact({ edgeStatus: 'none', componentDependents: 40, flowsOrGates: true, heavyFlows: true })).toBe('unknown');
    expect(ledgerImpact({ edgeStatus: 'derived', componentDependents: 0, flowsOrGates: true, heavyFlows: true })).toBe('medium');
    expect(ledgerImpact({ edgeStatus: 'recorded', componentDependents: 5, flowsOrGates: true, heavyFlows: true })).toBe('high');
  });

  it('marks a test file, so the first-edit hook can pass it by', async () => {
    write('src/store.test.ts', "import { store } from './store.js';\n");
    const ctx = await loadProjectContext(root);
    const test = buildLedgerSlice(ctx, { file: 'src/store.test.ts' }, { buildEdges: 'memory' });
    expect(test.ok && test.slice.testFile).toBe(true);
    expect(test.ok && test.slice.file).toBe('src/store.test.ts');
    const source = buildLedgerSlice(ctx, { file: 'src/store.ts' }, { buildEdges: 'memory' });
    expect(source.ok && 'testFile' in source.slice).toBe(false);

    for (const p of ['tests/summary.test.ts', 'src/__tests__/a.ts', 'src/a.spec.tsx', 'pkg/store_test.go', 'tests/test_store.py', 'app/StoreTests.swift', 'C:\\repo\\test\\a.ts', 'e2e/login.ts']) {
      expect(isTestPath(p), p).toBe(true);
    }
    for (const p of ['src/store.ts', 'src/latest.ts', 'src/contest/entry.ts', 'src/testing.ts', 'docs/specs/plan.md', 'src/Attest.java']) {
      expect(isTestPath(p), p).toBe(false);
    }
  });

  it('paradigm_purpose add_component hints at traps once, only for a component with files and no traps', async () => {
    const ctx = await loadProjectContext(root);
    const add = async (args: Record<string, unknown>): Promise<any> => {
      const { text } = await handlePurposePortalTool('paradigm_purpose_add_component', { purposeFile: 'src/.purpose', ...args }, ctx, async () => {});
      return { text, json: JSON.parse(text) };
    };
    const hinted = await add({ id: 'cart', description: 'Cart totals.', file: 'cart.ts' });
    expect(hinted.json.hint).toBe(TRAPS_HINT);
    expect(hinted.text.split(TRAPS_HINT)).toHaveLength(2); // once per call
    // An update of an entry that already names a path, still without traps.
    expect((await add({ id: 'view', description: 'The view, reworded.' })).json.hint).toBe(TRAPS_HINT);

    // No hint: traps given now, traps already there, or no file to deliver them for.
    expect('hint' in (await add({ id: 'cart', description: 'Cart totals.', traps: ['Amounts are integer cents.'] })).json).toBe(false);
    expect('hint' in (await add({ id: 'store', description: 'The store.' })).json).toBe(false);
    expect('hint' in (await add({ id: 'orphan', description: 'Names no file.' })).json).toBe(false);
    // Removing the traps brings it back.
    expect((await add({ id: 'cart', description: 'Cart totals.', traps: [] })).json.hint).toBe(TRAPS_HINT);
  });

  it("keeps folder labels out of the captain brief's affected symbols", async () => {
    const ctx = await loadProjectContext(root);
    // #store has two direct dependents: #view, and helper.ts, which only its folder (scope:src) names.
    const { text } = await handleCaptainTool('paradigm_captain_brief', { taskDescription: 'change the store component', symbols: ['#store'] }, ctx);
    const brief = JSON.parse(text);
    expect(brief.blastRadius.affectedSymbols).toContain('#view');
    expect(brief.blastRadius.affectedSymbols.filter((s: string) => s.startsWith('scope:'))).toEqual([]);
  });

  // @covers #ledger-slice:round-trip seen file
  it('carries obligations (9.0) beside every 8.5 key, with a state for each and unknown said out loud', async () => {
    const AT = '@';
    write('src/store.test.ts', `// ${AT}covers #store:round-trip seen record\nit('reads back what was stored', () => {});\n`);
    const store = (await ripple({ symbol: '#store' })).json;
    for (const key of ['symbol', 'type', 'files', 'edgeStatus', 'impact', 'analysis', 'traps', 'checks', 'summary', 'reviewScope']) {
      expect(store).toHaveProperty(key);
    }
    // The first ripple built the map, as it builds the import scan.
    expect(fs.existsSync(path.join(root, '.paradigm', 'map.json'))).toBe(true);
    expect(store.obligations).toMatchObject({
      symbols: ['#store'],
      total: 1,
      counts: { verifies: 0, preserves: 1, noneTagged: 0, unknown: 0 },
      map: 'built',
    });
    expect(store.obligations.obligations).toEqual([
      {
        id: 'o1',
        symbol: '#store',
        name: 'round-trip',
        medium: 'program',
        status: 'tagged',
        discharge: 'preserves',
        checks: ['src/store.test.ts'],
        state: 'has a check that preserves',
      },
    ]);
    expect((await ripple({ symbol: '#view' })).json.obligations.obligations[0]).toMatchObject({ status: 'none-tagged', state: 'has no tagged check', checks: [] });

    // A file only its folder names: the ledger cannot say, and says that.
    const ctx = await loadProjectContext(root);
    const loose = buildLedgerSlice(ctx, { file: 'src/helper.ts' });
    if (!loose.ok) throw new Error('no slice');
    expect(loose.slice.obligations).toMatchObject({
      total: 0,
      unknown: [{ file: 'src/helper.ts', reason: 'no-owner', text: 'no ledger here: search for usages before changing exports' }],
    });
    for (const answer of [store, loose.slice]) expect(JSON.stringify(answer)).not.toMatch(/\b(covered|safe|complete)\b/i);
  });
});
