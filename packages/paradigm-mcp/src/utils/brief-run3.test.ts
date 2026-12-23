// @covers #ledger-slice:round-trip seen output
// @covers #brief:round-trip seen output
// @covers #brief-index:round-trip seen file
/**
 * Handoff run 3 fixes in the slice and the brief renderer (Paradigm 9.0):
 * a symbol named in prose is not an edge, and with descriptions on the
 * description is not the first thing the budget cuts. Real files in a temp
 * project, the import scan built the way reindex builds it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex, getSymbol } from '@a-company/premise-core';
import { briefMetaLine, buildBrief } from './brief.js';
import { briefIndexDir, compileBriefIndex, readBriefEntry } from './brief-index.js';
import { rebuildImportEdges } from './import-edges-store.js';
import { buildLedgerSlice, isProseOnlyEdge, type LedgerSliceContext } from './ledger-slice.js';

let root: string;

function write(rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
async function ctx(): Promise<LedgerSliceContext> {
  rebuildImportEdges(root);
  const aggregation = await aggregateFromDirectory(root);
  return { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
}

const PROSE_TRAP = 'A sku arrives in any case: go through #product-lookup first, never #report-export.';

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brief-run3-')));
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: brief-run3\n');
  write('src/catalog/.purpose', 'version: "2.0"\ncomponents:\n  product-lookup:\n    description: Finds a product by sku in any case.\n    path: lookup.ts\n    traps:\n      - "Lookup returns the catalog spelling."\n  report-export:\n    description: Writes the stock report.\n    path: report.ts\n    traps:\n      - "Reports are written in UTC."\n');
  write('src/stock/.purpose', [
    'version: "2.0"', 'components:',
    '  stock-levels:', '    description: Stock on hand per sku. See #report-export for how it is printed.', '    path: levels.ts',
    '    traps:', `      - ${JSON.stringify(PROSE_TRAP)}`,
    '    checks:', '      - "npx vitest run src/stock"',
    '  stock-audit:', '    description: Audits the levels.', '    path: audit.ts', '    components: [stock-levels]', '    signals: ["!stock-audited"]',
    'signals:', '  stock-audited:', '    description: An audit finished.', '',
  ].join('\n'));
  write('src/catalog/lookup.ts', 'export const findProduct = (sku: string) => ({ sku });\n');
  write('src/catalog/report.ts', 'export const report = 1;\n');
  write('src/stock/levels.ts', 'export const levels = new Map<string, number>();\n');
  write('src/stock/audit.ts', "import { levels } from './levels.js';\nexport const audit = () => levels.size;\n");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('run 3: a symbol named in a trap or a description is not a dependency edge', () => {
  it('the index still links the mention; the slice shows only structured and imported edges, in both directions', async () => {
    const c = await ctx();
    // the index (unchanged): #stock-levels references both symbols its prose names
    const levels = getSymbol(c.index, '#stock-levels')!;
    expect(levels.references).toEqual(expect.arrayContaining(['#product-lookup', '#report-export']));
    expect(isProseOnlyEdge(levels, '#product-lookup')).toBe(true);
    expect(isProseOnlyEdge(levels, '#report-export')).toBe(true);
    // a name in a structured field is an edge, with or without its prefix
    const audit = getSymbol(c.index, '#stock-audit')!;
    expect(isProseOnlyEdge(audit, '#stock-levels')).toBe(false);
    expect(isProseOnlyEdge(audit, '!stock-audited')).toBe(false);

    const built = buildLedgerSlice(c, { file: 'src/stock/levels.ts' }, { depth: 1, buildEdges: false });
    if (!built.ok) throw new Error('no slice');
    const { slice } = built;
    expect(slice.analysis.dependsOn.map((d) => d.symbol)).toEqual([]);
    // the file's own trap is still shown in full, the symbols it names included
    expect(slice.traps).toEqual([PROSE_TRAP]);
    // and the traps of what its prose names do not arrive as "traps of what this file depends on"
    expect(slice.dependencyTraps).toBeUndefined();
    const text = buildBrief(c, { file: 'src/stock/levels.ts', channel: 'read' })!.text;
    expect(text).not.toContain('Depends on:');
    expect(text).not.toContain('Reports are written in UTC.');

    // the other direction: the named symbol does not get a recorded dependent
    const lookup = buildLedgerSlice(c, { symbol: '#product-lookup' }, { depth: 1, buildEdges: false });
    if (!lookup.ok) throw new Error('no slice');
    expect(lookup.slice.analysis.directlyAffected).toEqual([]);
    expect(buildBrief(c, { file: 'src/catalog/lookup.ts', channel: 'read' })!.text).not.toContain('Recorded dependents');

    // structured and imported edges stand
    const levelsSym = buildLedgerSlice(c, { symbol: '#stock-levels' }, { depth: 1, buildEdges: false });
    if (!levelsSym.ok) throw new Error('no slice');
    expect(levelsSym.slice.analysis.directlyAffected.map((d) => `${d.symbol} ${d.via}`)).toEqual(['#stock-audit both']);
    const auditSlice = buildLedgerSlice(c, { file: 'src/stock/audit.ts' }, { depth: 1, buildEdges: false });
    if (!auditSlice.ok) throw new Error('no slice');
    expect(auditSlice.slice.analysis.dependsOn.map((d) => d.symbol).sort()).toEqual(['!stock-audited', '#stock-levels']);
    // a dependency reached by a real edge still brings its trap
    expect(auditSlice.slice.dependencyTraps?.map((d) => d.symbol)).toEqual(['#stock-levels']);
  });
});

describe('run 3: with descriptions on, the description is cut after checks and dependency traps', () => {
  it('a tight budget loses the check before the About line; when even that cannot fit, the meta says description=cut', async () => {
    const c = await ctx();
    const roomy = buildBrief(c, { file: 'src/stock/levels.ts', channel: 'read', includeDescription: true })!;
    expect(roomy.text).toContain('About: Stock on hand per sku.');
    expect(roomy.meta).toMatchObject({ description: 'shown', checks: 1, traps: 1 });
    expect(briefMetaLine(roomy.meta)).not.toContain('description=');
    // a description is still off unless asked for, and then the meta says nothing about one
    expect(buildBrief(c, { file: 'src/stock/levels.ts', channel: 'read' })!.meta.description).toBeUndefined();

    // a budget the whole text does not fit: the check goes, the description stays
    const withoutCheck = roomy.text.length - 60;
    const tight = buildBrief(c, { file: 'src/stock/levels.ts', channel: 'read', includeDescription: true, maxChars: withoutCheck })!;
    expect(tight.meta).toMatchObject({ description: 'shown', checks: 0, traps: 1 });
    expect(tight.text).toContain('About: Stock on hand per sku.');
    expect(tight.text).not.toContain('npx vitest run src/stock');

    // tighter still: the description goes before the file's own trap, and the row can say so
    const floor = buildBrief(c, { file: 'src/stock/levels.ts', channel: 'read', includeDescription: true, maxChars: tight.text.length - 10 })!;
    expect(floor.meta).toMatchObject({ description: 'cut', traps: 1 });
    expect(floor.text).not.toContain('About:');
    expect(floor.text).toContain(PROSE_TRAP);
    expect(briefMetaLine(floor.meta)).toMatch(/ description=cut$/);
    expect(briefMetaLine(floor.meta)).toMatch(/^[a-z0-9=+ -]+$/); // the hook's meta alphabet
  });

  it('the compiled entry carries the item material of what the text shows, and reads it back strictly', async () => {
    const c = await ctx();
    compileBriefIndex(c);
    const entry = readBriefEntry(root, 'src/stock/levels.ts')!;
    expect(entry.items).toEqual({ traps: [{ text: PROSE_TRAP }], obligations: [], total: 0, checks: ['npx vitest run src/stock'] });
    expect(readBriefEntry(root, 'src/stock/audit.ts')!.items.traps).toEqual([{ from: '#stock-levels', text: PROSE_TRAP }]);
    // a hand-made third line of the wrong shape is no items, and the entry still reads
    const file = path.join(briefIndexDir(root), 'f', 'src', 'stock', 'levels.ts.b');
    const [meta, json] = fs.readFileSync(file, 'utf8').split('\n');
    fs.writeFileSync(file, `${meta}\n${json}\nitems {"traps":"all of them","obligations":[{"key":1}],"checks":[{"x":1}],"total":"many"}\n`);
    expect(readBriefEntry(root, 'src/stock/levels.ts')!.items).toEqual({ traps: [], obligations: [], total: 0, checks: [] });
    fs.writeFileSync(file, `${meta}\n${json}\nitems not json\n`);
    expect(readBriefEntry(root, 'src/stock/levels.ts')!.items).toEqual({ traps: [], obligations: [], total: 0, checks: [] });
  });
});
