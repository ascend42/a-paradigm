/**
 * #ledger-report: how much of the ledger can be trusted and delivered.
 *
 * ledgerReport(rootDir) measures three things `paradigm doctor` prints as
 * rows, each `ok` or `warn` and never `error`:
 *
 *   - description size: the median and p90 of component descriptions, and the
 *     ones over LEDGER_DESCRIPTION_WARN_CHARS. A measurement; no limit is
 *     enforced anywhere.
 *   - paths: declared `path` / `paths` / `file` / `files` / `tests` / `test` /
 *     `anchors` values that name nothing on disk.
 *   - edges: components that name no file (so import edges and the first-edit
 *     slice reach them only by folder), imports that did not resolve, and
 *     whether `.paradigm/import-edges.json` exists.
 *
 * A fourth row appears only when a `traps` or `checks` value was ignored by
 * the tolerant reader. A "Work map" row (9.0, #work-map) counts components by
 * ownership state, ways in, obligations by state and tags. The report reads;
 * it never builds the import scan, and it builds the map only in memory and
 * only when asked (`buildMap: 'memory'`).
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  aggregateFromDirectory,
  buildFileOwnership,
  buildImportGraph,
  declaredPathCandidates,
  declaredPathsOf,
  normalizeDeclaredPath,
  OWNER_PATH_KEYS,
  type AggregationResult,
  type MapFile,
  type MapStats,
  type SymbolEntry,
} from '@a-company/premise-core';
import { loadWorkMap } from './work-map-store.js';
import { readTrapsAndChecks } from '@a-company/purpose-core';
import { loadImportEdges } from './import-edges-store.js';
import { listProjectFiles } from './project-files.js';

/** A component description longer than this is listed (founder ruling, 2026-12-21). A warning, not a limit. */
export const LEDGER_DESCRIPTION_WARN_CHARS = 4000;

const CHECKED_PATH_KEYS: readonly string[] = [...OWNER_PATH_KEYS, 'tests', 'test'];

export interface LedgerReportRow {
  name: string;
  status: 'ok' | 'warn';
  message: string;
  fix?: string;
}

export interface LedgerReport {
  descriptions: {
    components: number;
    median: number;
    p90: number;
    threshold: number;
    /** Every component over the threshold, largest first. */
    over: Array<{ symbol: string; chars: number; purposeFile: string }>;
    largest: { symbol: string; chars: number; purposeFile: string } | null;
  };
  paths: {
    declared: number;
    /** Declared values that name nothing on disk. */
    missing: Array<{ symbol: string; key: string; path: string; purposeFile: string }>;
  };
  edges: {
    components: number;
    /** Components whose declared paths own no listed file. */
    withoutFile: string[];
    importEdges: 'built' | 'absent';
    scannedFiles: number;
    resolvedImports: number;
    /** Relative specifiers and path aliases the scan could not resolve. */
    unresolved: Array<{ file: string; specifier: string }>;
    /** Recorded component edges with no import behind them. Not drift; listed for inspection only. */
    recordedWithoutImport: Array<{ from: string; to: string }>;
  };
  /**
   * The work map's counts (9.0). `state` is `absent` when `.paradigm/map.json`
   * has not been built; then nothing is counted and nothing is claimed.
   */
  map: {
    state: 'built' | 'absent';
    generatedAt?: string;
    stats?: MapStats;
    /** Source files no component owns: folder-only files plus files no .purpose covers. */
    unownedFiles?: number;
    /** Tags that name nothing real, with file and line (at most 500). */
    invalidTags?: MapFile['checks']['invalid'];
    /** What the ways-in scan does not see. */
    notScanned?: string[];
    worklist?: MapFile['worklist'];
  };
  /** `traps` / `checks` values the tolerant reader skipped. */
  ignoredTrapsAndChecks: Array<{ symbol: string; field: 'traps' | 'checks'; index?: number; purposeFile: string }>;
  rows: LedgerReportRow[];
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo));
}

/**
 * The doctor row for the work map. `ok` unless a tag is invalid; never an
 * error. With no map it says so and counts nothing.
 */
export function workMapRow(map: LedgerReport['map']): LedgerReportRow {
  const s = map.stats;
  if (map.state === 'absent' || !s) {
    return {
      name: 'Work map',
      status: 'ok',
      message: 'map.json has not been built, so ownership, ways in, obligations and tags are unknown',
      fix: 'run paradigm reindex',
    };
  }
  const w = s.waysIn;
  const o = s.obligations;
  const message =
    `components: ${fmt(s.components.explicit)} explicit, ${fmt(s.components.derivedName)} derived by name, ${fmt(s.components.folder)} folder only, ${fmt(s.components.none)} none; ` +
    `${fmt(s.owners.folder + s.owners.none)} of ${fmt(s.files)} source files have no owning component; ` +
    `ways in: ${fmt(w.derived)} derived (cli ${fmt(w.byKind.cli)}, mcp ${fmt(w.byKind.mcp)}, http ${fmt(w.byKind.http)}, hook ${fmt(w.byKind.hook)}), ${fmt(w.recorded)} recorded, ${fmt(w.flowsNoneRecorded)} of ${fmt(w.flows)} flows none-recorded; ` +
    `obligations: ${fmt(o.total)} (verifies ${fmt(o.verifies)}, preserves ${fmt(o.preserves)}${s.handlerOnly > 0 ? ` of which ${fmt(s.handlerOnly)} handler only` : ''}, none-tagged ${fmt(o.noneTagged)}); ` +
    `tags: ${fmt(s.tags.valid)} valid, ${fmt(s.tags.invalid)} invalid, in ${fmt(s.tags.taggedFiles)} of ${fmt(s.tags.testFiles)} test files`;
  return {
    name: 'Work map',
    status: s.tags.invalid > 0 ? 'warn' : 'ok',
    message,
    ...(s.tags.invalid > 0 ? { fix: 'paradigm doctor --json lists each invalid tag with its file and line (ledger.map.invalidTags)' } : {}),
  };
}

function sample(items: readonly string[], n = 3): string {
  return items.slice(0, n).join('; ') + (items.length > n ? `; and ${fmt(items.length - n)} more` : '');
}

/**
 * Measure the ledger at `rootDir`. `aggregation` and `files` may be passed by
 * a caller that already has them (doctor lists the project's files once).
 */
export async function ledgerReport(
  rootDir: string,
  given: { aggregation?: AggregationResult; files?: readonly string[]; buildMap?: 'memory' | false } = {},
): Promise<LedgerReport> {
  const root = path.resolve(rootDir);
  const aggregation = given.aggregation ?? (await aggregateFromDirectory(root));
  const files = given.files ?? listProjectFiles(root).files;
  const rel = (abs: string): string => path.relative(root, abs).split(path.sep).join('/');

  const components: SymbolEntry[] = aggregation.symbols.filter(
    (s) => s.type === 'component' && s.source === 'purpose' && s.declared !== false,
  );

  // ── Description size ──
  const sized = components
    .map((c) => ({ symbol: c.symbol, chars: (c.description ?? '').length, purposeFile: rel(c.filePath) }))
    .sort((a, b) => b.chars - a.chars || (a.symbol < b.symbol ? -1 : 1));
  const ascending = sized.map((s) => s.chars).reverse();
  const descriptions: LedgerReport['descriptions'] = {
    components: components.length,
    median: quantile(ascending, 0.5),
    p90: quantile(ascending, 0.9),
    threshold: LEDGER_DESCRIPTION_WARN_CHARS,
    over: sized.filter((s) => s.chars > LEDGER_DESCRIPTION_WARN_CHARS),
    largest: sized.length > 0 && sized[0].chars > 0 ? sized[0] : null,
  };

  // ── Declared paths that name nothing ──
  const paths: LedgerReport['paths'] = { declared: 0, missing: [] };
  const ignoredTrapsAndChecks: LedgerReport['ignoredTrapsAndChecks'] = [];
  for (const c of components) {
    const purposeFile = rel(c.filePath);
    const purposeDir = path.posix.dirname(purposeFile);
    for (const key of CHECKED_PATH_KEYS) {
      for (const raw of declaredPathsOf(c.data, [key])) {
        // A value with a space is a command or a sentence, not a path.
        if (/\s/.test(raw.trim()) || !normalizeDeclaredPath(raw)) continue;
        const candidates = declaredPathCandidates(purposeDir, raw);
        // A path that leaves the root cannot be checked from here; it is not opened.
        if (candidates.length === 0) continue;
        paths.declared++;
        if (!candidates.some((p) => fs.existsSync(path.join(root, p)))) {
          paths.missing.push({ symbol: c.symbol, key, path: raw, purposeFile });
        }
      }
    }
    for (const ignored of readTrapsAndChecks(c.data).ignored) {
      ignoredTrapsAndChecks.push({
        symbol: c.symbol,
        field: ignored.field,
        ...(ignored.index !== undefined ? { index: ignored.index } : {}),
        purposeFile,
      });
    }
  }

  // ── Edges ──
  const ownership = buildFileOwnership(root, aggregation.symbols, aggregation.purposeFiles, files);
  const scan = loadImportEdges(root, { build: false });
  const edges: LedgerReport['edges'] = {
    components: components.length,
    withoutFile: components.filter((c) => ownership.filesOf(c.symbol).length === 0).map((c) => c.symbol),
    importEdges: scan ? 'built' : 'absent',
    scannedFiles: scan?.stats.files ?? 0,
    resolvedImports: scan?.stats.resolved ?? 0,
    unresolved: [],
    recordedWithoutImport: [],
  };
  if (scan) {
    for (const file of Object.keys(scan.files)) {
      for (const specifier of scan.files[file].unresolved ?? []) edges.unresolved.push({ file, specifier });
    }
    const graph = buildImportGraph(scan, ownership);
    const scanned = (symbol: string): boolean => ownership.filesOf(symbol).some((f) => graph.scanned(f));
    const componentSet = new Set(components.map((c) => c.symbol));
    for (const c of components) {
      if (!scanned(c.symbol)) continue;
      const derived = new Set(graph.dependenciesOf(c.symbol));
      for (const to of c.references) {
        if (to !== c.symbol && componentSet.has(to) && scanned(to) && !derived.has(to)) {
          edges.recordedWithoutImport.push({ from: c.symbol, to });
        }
      }
    }
  }

  // ── Rows ──
  const rows: LedgerReportRow[] = [];

  const sizeMessage =
    `${fmt(descriptions.components)} component${descriptions.components === 1 ? '' : 's'}; ` +
    `median ${fmt(descriptions.median)} chars, p90 ${fmt(descriptions.p90)}; ` +
    `${fmt(descriptions.over.length)} over ${fmt(LEDGER_DESCRIPTION_WARN_CHARS)}` +
    (descriptions.largest
      ? `; largest ${descriptions.largest.symbol} ${fmt(descriptions.largest.chars)} (${descriptions.largest.purposeFile})`
      : '');
  rows.push({
    name: 'Ledger description size',
    status: descriptions.over.length > 0 ? 'warn' : 'ok',
    message: sizeMessage,
    ...(descriptions.over.length > 0
      ? { fix: 'Rewrite long entries to the current truth; move what crosses files into traps and checks. Nothing is enforced.' }
      : {}),
  });

  if (paths.missing.length > 0) {
    rows.push({
      name: 'Ledger paths',
      status: 'warn',
      message:
        `${fmt(paths.missing.length)} of ${fmt(paths.declared)} declared paths name missing files: ` +
        sample(paths.missing.map((m) => `${m.symbol} → ${m.path}`)),
      fix: 'Correct or remove each path in its .purpose (paradigm doctor --json lists them all)',
    });
  } else {
    rows.push({
      name: 'Ledger paths',
      status: 'ok',
      message: paths.declared > 0 ? `All ${fmt(paths.declared)} declared paths exist` : 'No component declares a path',
    });
  }

  const edgeParts: string[] = [];
  const edgeFixes: string[] = [];
  if (edges.withoutFile.length > 0) {
    edgeParts.push(
      `${fmt(edges.withoutFile.length)} of ${fmt(edges.components)} components name no file, so derived edges and the first-edit slice reach them only by folder`,
    );
    edgeFixes.push('add path: to components as you touch them');
  }
  if (!scan) {
    edgeParts.push('import-edges.json has not been built');
    edgeFixes.push('run paradigm reindex');
  } else if (edges.unresolved.length > 0) {
    edgeParts.push(`${fmt(edges.unresolved.length)} import${edges.unresolved.length === 1 ? '' : 's'} unresolved`);
    edgeFixes.push('paradigm doctor --json lists the unresolved imports (path aliases are not followed)');
  }
  const scannedNote = scan
    ? `${fmt(edges.resolvedImports)} imports resolved across ${fmt(edges.scannedFiles)} TS/JS files`
    : '';
  rows.push({
    name: 'Ledger edges',
    status: edgeParts.length > 0 ? 'warn' : 'ok',
    message:
      edgeParts.length > 0
        ? edgeParts.join('; ') + (scannedNote ? ` (${scannedNote})` : '')
        : `Every component names a file; ${scannedNote}`,
    ...(edgeFixes.length > 0 ? { fix: edgeFixes.join('; ') } : {}),
  });

  if (ignoredTrapsAndChecks.length > 0) {
    rows.push({
      name: 'Ledger traps and checks',
      status: 'warn',
      message:
        `${fmt(ignoredTrapsAndChecks.length)} value${ignoredTrapsAndChecks.length === 1 ? '' : 's'} ignored (each must be a string or a list of strings): ` +
        sample(ignoredTrapsAndChecks.map((i) => `${i.symbol} ${i.field}${i.index !== undefined ? `[${i.index}]` : ''} (${i.purposeFile})`)),
      fix: 'Write traps and checks as a list of one-sentence strings',
    });
  }

  // ── Work map (9.0): a measurement, never a failure ──
  const workMap = loadWorkMap({ rootDir: root, aggregation }, { build: given.buildMap === 'memory' ? 'memory' : false });
  const map: LedgerReport['map'] = workMap
    ? {
        state: 'built',
        generatedAt: workMap.generatedAt,
        stats: workMap.stats,
        unownedFiles: workMap.stats.owners.folder + workMap.stats.owners.none,
        invalidTags: workMap.checks.invalid,
        notScanned: workMap.waysInNotScanned,
        worklist: workMap.worklist,
      }
    : { state: 'absent' };
  rows.push(workMapRow(map));

  return { descriptions, paths, edges, map, ignoredTrapsAndChecks, rows };
}
