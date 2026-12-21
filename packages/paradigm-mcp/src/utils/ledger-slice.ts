/**
 * #ledger-slice: what the ledger knows about one symbol or one file.
 *
 * buildLedgerSlice is the single builder behind `paradigm_ripple`, the CLI
 * `paradigm ripple`, the first-edit hook and the baseline script. It joins:
 *
 *   - recorded edges: what a .purpose or portal.yaml wrote (SymbolEntry
 *     references / referencedBy, read from the index, never changed here);
 *   - derived edges: TS/JS imports (premise-core #import-edges), through the
 *     file-ownership map;
 *   - the entry's `traps` and `checks` (purpose-core readTrapsAndChecks).
 *
 * It never returns a description unless asked, and it never reads a missing
 * edge as evidence: when nothing is recorded and nothing could be derived,
 * `impact` is "unknown" and the answer says why.
 */

import * as path from 'path';
import {
  resolveSymbol,
  getReferencesTo,
  getReferencesFrom,
  getSymbol,
  buildFileOwnership,
  buildImportGraph,
  type SymbolEntry,
  type SymbolIndex,
  type FileOwnership,
  type ImportGraph,
  type ImportEdgeFile,
} from '@a-company/premise-core';
import { readTrapsAndChecks } from '@a-company/purpose-core';
import type { ProjectContext } from './index-loader.js';
import { loadImportEdges } from './import-edges-store.js';
import { listProjectFiles } from './project-files.js';

export type LedgerSliceContext = Pick<ProjectContext, 'rootDir' | 'index' | 'aggregation'>;

export type LedgerSliceTarget = { symbol: string } | { file: string };

export interface LedgerSliceOptions {
  /** Hops to follow for indirect dependents (default 3, 1 to 5). */
  depth?: number;
  /** Return the symbol's own description. Off by default. */
  includeDescription?: boolean;
  /**
   * What to do when `.paradigm/import-edges.json` is absent: `true` (default)
   * scans and writes it, `'memory'` scans without writing (read-only
   * commands), `false` derives nothing (`import-edges-not-built`).
   */
  buildEdges?: boolean | 'memory';
}

export type EdgeStatus = 'recorded' | 'derived' | 'recorded+derived' | 'none';
export type EdgeVia = 'recorded' | 'import' | 'both';
/** Why no edge could be derived for the target. */
export type EdgeReason = 'no-owned-files' | 'language-not-scanned' | 'import-edges-not-built';
export type LedgerImpact = 'low' | 'medium' | 'high' | 'unknown';

export interface LedgerEdge {
  /** A symbol, or `scope:<dir>` for files no component names. */
  symbol: string;
  type: string;
  via: EdgeVia;
}

export interface LedgerSlice {
  /** The symbol, or `scope:<dir>` when the target is a file no component names. */
  symbol: string;
  type: string;
  /** Set for a `{ file }` request: the file asked about, root-relative. */
  file?: string;
  /** Set for a `{ file }` request with more than one owning component. */
  owners?: string[];
  /** Paths the component declares (a directory ends with `/`), or the file asked about. At most 10. */
  files: string[];
  edgeStatus: EdgeStatus;
  /** Present when no edge could be derived. */
  edgeReason?: EdgeReason;
  impact: LedgerImpact;
  /** Capped lists (LEDGER_EDGE_CAP, LEDGER_INDIRECT_CAP; recorded edges first, folders last); `summary` has the full counts. */
  analysis: {
    directlyAffected: LedgerEdge[];
    indirectlyAffected: string[];
    dependsOn: LedgerEdge[];
    /** Files outside the target that import it. `files` holds at most 10. */
    importers: { count: number; files: string[] };
  };
  traps: string[];
  checks: string[];
  /** Set when `checks` was absent and the entry's `tests` list was used. */
  checksFrom?: 'tests';
  description?: string;
  summary: {
    directCount: number;
    indirectCount: number;
    totalAffected: number;
    dependsOnCount: number;
    levelsAnalyzed: number;
  };
  reviewScope: string[];
}

export type LedgerSliceResult =
  | { ok: true; slice: LedgerSlice; entry: SymbolEntry | null }
  | { ok: false; reason: 'not-found' | 'ambiguous'; candidates: string[] };

export const LEDGER_IMPORTER_CAP = 10;
export const LEDGER_TRAP_CAP = 5;
export const LEDGER_CHECK_CAP = 5;
/** directlyAffected and dependsOn hold at most this many; `summary` carries the full counts. */
export const LEDGER_EDGE_CAP = 20;
/** indirectlyAffected holds at most this many names; `summary.indirectCount` is the full count. */
export const LEDGER_INDIRECT_CAP = 10;
const FILES_CAP = 10;

// ── Derived state, per index ─────────────────────────────────────────────────

interface Derived {
  edges: ImportEdgeFile | null;
  ownership: FileOwnership;
  graph: ImportGraph | null;
  scannedFiles: number;
}

const derivedCache = new WeakMap<SymbolIndex, Derived>();

/** Ownership and the import graph for a context. Rebuilt when the index or the scan changes. */
function derive(ctx: LedgerSliceContext, opts: LedgerSliceOptions): Derived {
  const hit = derivedCache.get(ctx.index);
  // An in-memory scan is taken once per index, not once per call.
  if (hit?.edges && opts.buildEdges === 'memory') return hit;
  const edges = loadImportEdges(ctx.rootDir, { build: opts.buildEdges ?? true });
  if (hit && hit.edges === edges) return hit;
  const files = listProjectFiles(ctx.rootDir).files;
  const ownership = buildFileOwnership(ctx.rootDir, ctx.aggregation.symbols, ctx.aggregation.purposeFiles, files);
  const derived: Derived = {
    edges,
    ownership,
    graph: edges ? buildImportGraph(edges, ownership) : null,
    scannedFiles: edges ? edges.stats.files : 0,
  };
  derivedCache.set(ctx.index, derived);
  return derived;
}

/** The ownership map and import graph a slice is built from, for callers that report on the whole ledger. */
export function ledgerGraph(ctx: LedgerSliceContext, opts: LedgerSliceOptions = {}): Derived {
  return derive(ctx, opts);
}

// ── Builder ──────────────────────────────────────────────────────────────────

function toRootRelative(rootDir: string, file: string): string | null {
  const abs = path.resolve(rootDir, file);
  const rel = path.relative(path.resolve(rootDir), abs).split(path.sep).join('/');
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

function isTestFile(file: string): boolean {
  return /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file);
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${fmt(n)} ${n === 1 ? one : many}`;
}

/**
 * Build the slice for a symbol or a file. A file resolves to the component
 * that names it, or to its folder's scope; its importers are then the
 * importers of that one file.
 */
export function buildLedgerSlice(
  ctx: LedgerSliceContext,
  target: LedgerSliceTarget,
  opts: LedgerSliceOptions = {},
): LedgerSliceResult {
  const maxDepth = Math.min(Math.max(Math.trunc(opts.depth || 3), 1), 5);
  const derived = derive(ctx, opts);
  const { ownership, graph } = derived;

  // ── Resolve the target ──
  let entry: SymbolEntry | null = null;
  let label: string;
  let file: string | undefined;
  let owners: string[] | undefined;
  let focus: string[];

  if ('symbol' in target) {
    const resolved = resolveSymbol(ctx.index, target.symbol);
    if (!resolved.entry) {
      return {
        ok: false,
        reason: resolved.candidates.length > 1 ? 'ambiguous' : 'not-found',
        candidates: resolved.candidates.map((c) => c.symbol),
      };
    }
    entry = resolved.entry;
    label = entry.symbol;
    focus = ownership.filesOf(label);
  } else {
    const rel = toRootRelative(ctx.rootDir, target.file);
    if (!rel) return { ok: false, reason: 'not-found', candidates: [] };
    file = rel;
    focus = [rel];
    const named = ownership.ownersOf(rel);
    if (named.length > 0) {
      entry = getSymbol(ctx.index, named[0]) ?? null;
      label = named[0];
      if (named.length > 1) owners = named;
    } else {
      label = ownership.scopeOf(rel) ?? 'scope:.';
    }
  }

  // ── Recorded edges (the index, untouched) ──
  const recordedDirect = entry ? getReferencesTo(ctx.index, entry.symbol) : [];
  const recordedDepends = entry ? getReferencesFrom(ctx.index, entry.symbol) : [];
  const hasRecorded = recordedDirect.length + recordedDepends.length > 0;

  // ── Derived edges ──
  let edgeReason: EdgeReason | undefined;
  let importerFiles: string[] = [];
  const derivedDirect = new Set<string>();
  const derivedDepends = new Set<string>();
  if (!graph) {
    edgeReason = 'import-edges-not-built';
  } else if (focus.length === 0) {
    edgeReason = 'no-owned-files';
  } else {
    const scanned = focus.filter((f) => graph.scanned(f));
    if (scanned.length === 0) {
      edgeReason = 'language-not-scanned';
    } else {
      const inside = new Set(file ? focus : ownership.filesOf(label));
      const seen = new Set<string>();
      for (const f of focus) {
        for (const importer of graph.importersOf(f)) {
          if (inside.has(importer) || seen.has(importer)) continue;
          seen.add(importer);
          for (const owner of ownership.ownerLabels(importer)) if (owner !== label) derivedDirect.add(owner);
        }
        for (const imported of graph.importsOf(f)) {
          if (inside.has(imported)) continue;
          for (const owner of ownership.ownerLabels(imported)) if (owner !== label) derivedDepends.add(owner);
        }
      }
      // Source before tests: the capped list should show what breaks, not what checks it.
      importerFiles = [...seen].sort((a, b) => Number(isTestFile(a)) - Number(isTestFile(b)) || (a < b ? -1 : a > b ? 1 : 0));
    }
  }
  const derivedCovered = edgeReason === undefined;

  const typeOf = (symbol: string): string =>
    symbol.startsWith('scope:') ? 'scope' : getSymbol(ctx.index, symbol)?.type ?? 'component';
  const merge = (recorded: readonly SymbolEntry[], fromImports: ReadonlySet<string>): LedgerEdge[] => {
    const out = new Map<string, LedgerEdge>();
    for (const r of recorded) out.set(r.symbol, { symbol: r.symbol, type: r.type, via: 'recorded' });
    for (const s of [...fromImports].sort()) {
      const existing = out.get(s);
      if (existing) existing.via = 'both';
      else out.set(s, { symbol: s, type: typeOf(s), via: 'import' });
    }
    return [...out.values()];
  };
  const directlyAffected = merge(recordedDirect, derivedDirect);
  const dependsOn = merge(recordedDepends, derivedDepends);

  // ── Indirect dependents: recorded and import edges, symbols only ──
  // A scope is a folder, not a unit of change; following its imports would
  // name most of the project, so the walk stops at one.
  const visited = new Set<string>([label, ...directlyAffected.map((d) => d.symbol)]);
  const indirect: string[] = [];
  let frontier = directlyAffected.map((d) => d.symbol).filter((s) => !s.startsWith('scope:'));
  for (let level = 1; level < maxDepth && frontier.length > 0; level++) {
    const next: string[] = [];
    for (const s of frontier) {
      const dependents = [
        ...getReferencesTo(ctx.index, s).map((r) => r.symbol),
        ...(graph ? graph.dependentsOf(s).filter((d) => !d.startsWith('scope:')) : []),
      ];
      for (const d of dependents) {
        if (visited.has(d)) continue;
        visited.add(d);
        indirect.push(d);
        next.push(d);
      }
    }
    frontier = next;
  }

  // ── Status, impact ──
  const edgeStatus: EdgeStatus = hasRecorded
    ? derivedCovered
      ? 'recorded+derived'
      : 'recorded'
    : derivedCovered
      ? 'derived'
      : 'none';
  const totalAffected = directlyAffected.length + indirect.length;
  let impact: LedgerImpact = 'low';
  if (edgeStatus === 'none') impact = 'unknown';
  else if (totalAffected > 10) impact = 'high';
  else if (totalAffected > 3) impact = 'medium';

  // ── Traps and checks ──
  const read = readTrapsAndChecks(entry?.data);
  let checks = read.checks;
  let checksFrom: 'tests' | undefined;
  if (checks.length === 0 && entry?.data && typeof entry.data === 'object') {
    const tests = (entry.data as Record<string, unknown>).tests;
    const list = typeof tests === 'string' ? [tests] : Array.isArray(tests) ? tests : [];
    const usable = list.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    if (usable.length > 0) {
      checks = usable;
      checksFrom = 'tests';
    }
  }

  // ── Review scope: facts and next steps, in the tool's own words ──
  const reviewScope: string[] = [];
  if (edgeStatus === 'none') {
    reviewScope.push(
      `No edges recorded for this symbol and none derived (\`${edgeReason}\`). This is not evidence that nothing depends on it. Search for usages before changing its interface.`,
    );
  } else {
    if (directlyAffected.length > 0) {
      reviewScope.push(`Review ${plural(directlyAffected.length, 'direct dependent')} for breaking changes`);
    }
    if (indirect.length > 0) {
      reviewScope.push(`Scan ${plural(indirect.length, 'indirect dependent')} for cascading effects`);
    }
    const byFolder = directlyAffected.filter((d) => d.type === 'scope').length;
    if (byFolder > 0) {
      reviewScope.push(
        `${plural(byFolder, 'dependent is', 'dependents are')} known only by folder (scope:<dir>): no component names the importing files`,
      );
    }
    if (derivedCovered && importerFiles.length === 0) {
      reviewScope.push(
        `0 importers among ${fmt(derived.scannedFiles)} scanned TS/JS files` +
          (recordedDirect.length === 0 ? '; no dependents recorded' : ''),
      );
    }
    if (!derivedCovered) {
      reviewScope.push(
        `Recorded edges only: none could be derived from imports (\`${edgeReason}\`). Search for usages before changing its interface.`,
      );
    }
  }

  const declared = file ? [file] : ownership.declaredOf(label);
  const slice: LedgerSlice = {
    symbol: label,
    type: entry ? entry.type : 'scope',
    ...(file ? { file } : {}),
    ...(owners ? { owners } : {}),
    files: declared.slice(0, FILES_CAP),
    edgeStatus,
    ...(edgeReason ? { edgeReason } : {}),
    impact,
    analysis: {
      directlyAffected: directlyAffected.slice(0, LEDGER_EDGE_CAP),
      indirectlyAffected: indirect.slice(0, LEDGER_INDIRECT_CAP),
      dependsOn: dependsOn.slice(0, LEDGER_EDGE_CAP),
      importers: { count: importerFiles.length, files: importerFiles.slice(0, LEDGER_IMPORTER_CAP) },
    },
    traps: read.traps.slice(0, LEDGER_TRAP_CAP),
    checks: checks.slice(0, LEDGER_CHECK_CAP),
    ...(checksFrom ? { checksFrom } : {}),
    ...(opts.includeDescription && entry?.description ? { description: entry.description } : {}),
    summary: {
      directCount: directlyAffected.length,
      indirectCount: indirect.length,
      totalAffected,
      dependsOnCount: dependsOn.length,
      levelsAnalyzed: maxDepth,
    },
    reviewScope,
  };
  return { ok: true, slice, entry };
}

/**
 * The slice (or an answer built on it) as indented JSON with each
 * `{ symbol, type, via }` edge and `{ gate }` on one line, which is what the ripple tool and
 * `paradigm ripple --json` print.
 */
export function formatLedgerJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(
      /\{\n\s+"symbol": ("(?:[^"\\]|\\.)*"),\n\s+"type": ("(?:[^"\\]|\\.)*"),\n\s+"via": ("(?:[^"\\]|\\.)*")\n\s+\}/g,
      '{ "symbol": $1, "type": $2, "via": $3 }',
    )
    .replace(/\{\n\s+"gate": ("(?:[^"\\]|\\.)*")\n\s+\}/g, '{ "gate": $1 }');
}
