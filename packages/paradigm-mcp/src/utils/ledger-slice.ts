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
 *   - the entry's `traps` and `checks` (purpose-core readTrapsAndChecks);
 *   - `dependencyTraps`: the traps of what the target directly depends on, so
 *     a rule recorded where it is made reaches whoever edits a file that
 *     imports it; when those leave a slot free, the traps of what they depend
 *     on (two hops, never further). Never a dependency's checks.
 *
 * Since 9.0 it also carries `obligations` (#obligations): what a change to the
 * target obliges someone to show, each with its state in the check map.
 *
 * It never returns a description unless asked, and it never reads a missing
 * edge as evidence: when nothing is recorded and nothing could be derived,
 * `impact` is "unknown" and the answer says why. Otherwise `impact` comes from
 * ledgerImpact: direct component dependents, and flows or gates.
 */

import { isTestPath } from './test-path.js';
import * as path from 'path';
import {
  resolveSymbol,
  getReferencesTo,
  getReferencesFrom,
  getSymbol,
  buildFileOwnership,
  buildImportGraph,
  isOwnerEdge,
  IMPORT_EDGE_EXTENSIONS,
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
import { obligationsFor, type ObligationList } from './obligations.js';

export type LedgerSliceContext = Pick<ProjectContext, 'rootDir' | 'index' | 'aggregation'>;

export type LedgerSliceTarget = { symbol: string } | { file: string };

export interface LedgerSliceOptions {
  /** Hops to follow for indirect dependents (default LEDGER_DEFAULT_DEPTH, 1 to 5). */
  depth?: number;
  /** Return the symbol's own description. Off by default. */
  includeDescription?: boolean;
  /**
   * What to do when `.paradigm/import-edges.json` is absent: `true` (default)
   * scans and writes it, `'memory'` scans without writing (read-only
   * commands), `false` derives nothing (`import-edges-not-built`).
   */
  buildEdges?: boolean | 'memory';
  /**
   * The same choice for `.paradigm/map.json`, which `obligations` reads.
   * Default: what `buildEdges` says.
   */
  buildMap?: boolean | 'memory';
}

export type EdgeStatus = 'recorded' | 'derived' | 'recorded+derived' | 'none';
export type EdgeVia = 'recorded' | 'import' | 'both';
/**
 * Why no edge could be derived for the target:
 *   - `no-owned-files`: the component declares no path that names a listed file;
 *   - `language-not-scanned`: its files are not TypeScript or JavaScript;
 *   - `not-in-scan`: a TS/JS file the import scan does not list (created or
 *     added since the last `paradigm reindex`);
 *   - `import-edges-not-built`: `.paradigm/import-edges.json` is absent and
 *     the caller asked for no build (`buildEdges: false`), or a build failed.
 */
export type EdgeReason = 'no-owned-files' | 'language-not-scanned' | 'not-in-scan' | 'import-edges-not-built';

/** One line per reason, for callers that print the code (the first-edit hook, the CLI). */
export const EDGE_REASON_HINTS: Readonly<Record<EdgeReason, string>> = Object.freeze({
  'no-owned-files': 'no path in its .purpose names a project file',
  'language-not-scanned': 'only TypeScript and JavaScript imports are scanned',
  'not-in-scan': 'the file is newer than the import scan; run `paradigm reindex`',
  'import-edges-not-built': 'the import scan has not been built; run `paradigm reindex`',
});
export type LedgerImpact = 'low' | 'medium' | 'high' | 'unknown';

/** What `impact` is computed from. `buildLedgerSlice` returns it, so a caller that knows more (ripple's flow index) can ask again. */
export interface LedgerImpactBasis {
  edgeStatus: EdgeStatus;
  /** Direct dependents that are components: recorded ones, and owners of non-test files that import the target. No folder scopes. */
  componentDependents: number;
  /** A flow or a gate is among the direct dependents. */
  flowsOrGates: boolean;
  /** Many flows or flow steps run through the target (ripple's flow index). Lifts one level. */
  heavyFlows?: boolean;
}

/**
 * Cut points for `impact`, on the count of direct component dependents.
 * Chosen 2026-12-21 from every declared component with at least one edge in
 * a-paradigm (860) and a-gnomon (230): they put 9% and 17% at high and 22%
 * and 31% at medium. Indirect dependents do not count: three hops reach 60 or
 * more symbols for 70% of a-gnomon's components, so any weight on them marks
 * nearly everything high again (209 of 246 before this rule).
 */
export const LEDGER_IMPACT_HIGH_AT = 8;
export const LEDGER_IMPACT_MEDIUM_AT = 5;

/**
 * `impact` for a target. `unknown` when no edge is recorded or derived. Else
 * the level of its direct component dependents, where a flow or gate among
 * the dependents makes it at least medium and heavy flow use lifts it one
 * level. Never more than one level above what the dependents alone give.
 */
export function ledgerImpact(basis: LedgerImpactBasis): LedgerImpact {
  if (basis.edgeStatus === 'none') return 'unknown';
  const base = basis.componentDependents >= LEDGER_IMPACT_HIGH_AT ? 2 : basis.componentDependents >= LEDGER_IMPACT_MEDIUM_AT ? 1 : 0;
  const level = basis.heavyFlows ? Math.min(base + 1, 2) : basis.flowsOrGates ? Math.max(base, 1) : base;
  return level === 2 ? 'high' : level === 1 ? 'medium' : 'low';
}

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
  /** Set for a `{ file }` request when the file is a test file (isTestPath). */
  testFile?: true;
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
    /**
     * Files outside the target that import it. `count` is the full number;
     * `files` holds at most LEDGER_IMPORTER_CAP of them and `truncated` is set
     * when it is not the whole list.
     */
    importers: { count: number; files: string[]; truncated?: true };
  };
  traps: string[];
  checks: string[];
  /** Set when `checks` was absent and the entry's `tests` list was used. */
  checksFrom?: 'tests';
  /**
   * Traps of the symbols the target depends on (recorded or derived edges,
   * never a folder scope). Direct dependencies first (`hops: 1`): for a file,
   * what the file itself imports comes before what only its owning component
   * depends on. When they fill fewer than LEDGER_DEPENDENCY_CAP entries, the
   * dependencies of those dependencies follow (`hops: 2`, with `via` naming
   * the direct dependency that leads there). Never a third hop. At most
   * LEDGER_DEPENDENCY_CAP entries of LEDGER_DEPENDENCY_TRAP_CAP traps each in
   * all; none repeats one of `traps` or an earlier entry's. Absent when empty.
   */
  dependencyTraps?: LedgerDependencyTraps[];
  description?: string;
  /**
   * What a change here obliges someone to show (9.0, #obligations): each
   * obligation with its state (`tagged` and whether the check verifies or
   * preserves, `none-tagged`, or `unknown` with the reason). Absent when
   * there is nothing to list and nothing unknown to report.
   */
  obligations?: ObligationList;
  summary: {
    directCount: number;
    /**
     * The direct dependents `impact` counts: components, through recorded
     * edges or non-test importing files. buildLedgerSlice always sets it; it
     * is optional so a slice written by hand before 8.5 still type-checks.
     */
    componentDependents?: number;
    indirectCount: number;
    totalAffected: number;
    dependsOnCount: number;
    levelsAnalyzed: number;
  };
  reviewScope: string[];
}

export interface LedgerDependencyTraps {
  symbol: string;
  traps: string[];
  /** 1: the target depends on it directly. 2: a direct dependency does. Absent on a slice built before 8.5. */
  hops?: 1 | 2;
  /** For `hops: 2`, the direct dependency it was reached through. */
  via?: string;
}

export type LedgerSliceResult =
  | { ok: true; slice: LedgerSlice; entry: SymbolEntry | null; impactBasis: LedgerImpactBasis }
  | { ok: false; reason: 'not-found' | 'ambiguous'; candidates: string[] };

/**
 * Hops followed when the caller gives no depth. One default for the MCP tool
 * and the CLI, so both give the same `summary` for the same symbol.
 */
export const LEDGER_DEFAULT_DEPTH = 3;
export const LEDGER_IMPORTER_CAP = 10;
export const LEDGER_TRAP_CAP = 5;
export const LEDGER_CHECK_CAP = 5;
/** dependencyTraps names at most this many dependencies, */
export const LEDGER_DEPENDENCY_CAP = 3;
/** and at most this many traps for each. */
export const LEDGER_DEPENDENCY_TRAP_CAP = 2;
/** The second hop reads the entries of at most this many candidates, then stops. */
export const LEDGER_SECOND_HOP_CANDIDATES = 30;
/** directlyAffected and dependsOn hold at most this many; `summary` carries the full counts. */
export const LEDGER_EDGE_CAP = 20;
/** indirectlyAffected holds at most this many names; `summary.indirectCount` is the full count. */
export const LEDGER_INDIRECT_CAP = 10;
/** `obligations.obligations` holds at most this many; `obligations.total` is the full count. */
export const LEDGER_OBLIGATION_CAP = 20;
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

// ── Recorded edges: structured fields only ───────────────────────────────────

/**
 * The fields of an entry that are prose. The index links every `#symbol`
 * found anywhere in an entry's data, so a trap that says "call #product-lookup
 * first" made its component a recorded dependent of #product-lookup (run 3).
 * A name in prose is a mention, not an edge.
 */
const PROSE_FIELDS = new Set(['description', 'traps', 'checks']);
/** The index's own reference pattern (premise-core aggregator, resolveReferences). */
const REFERENCE_PATTERN = /(?:\?[@#$%~^!]|[@#$%~^!?])[a-zA-Z][\w-]*/g;
interface Mentions { structured: Set<string>; prose: Set<string>; bare: Set<string> }
const mentionCache = new WeakMap<object, Mentions>();

function mentionsOf(data: unknown): Mentions {
  if (!data || typeof data !== 'object') return { structured: new Set(), prose: new Set(), bare: new Set() };
  const hit = mentionCache.get(data);
  if (hit) return hit;
  const scan = (prose: boolean): Set<string> => {
    let text = '';
    try {
      text = JSON.stringify(data, (key, value) =>
        key === 'anchors' || key === 'referencedFrom' || (PROSE_FIELDS.has(key) ? !prose : false) ? undefined : value) ?? '';
    } catch {
      // a cycle: nothing to read
    }
    return new Set(text.match(REFERENCE_PATTERN) ?? []);
  };
  // `structured`: prefixed names anywhere outside the prose fields. `bare`: every whole string value
  // there, because the index also links a bare id in a reference field (`component: session-row`).
  const structured = scan(false);
  const bare = new Set<string>();
  const walk = (node: unknown, depth: number): void => {
    if (typeof node === 'string') {
      if (node.length <= 120) bare.add(node);
    } else if (node && typeof node === 'object' && depth < 8) {
      for (const [key, value] of Array.isArray(node) ? node.entries() : Object.entries(node)) {
        if (typeof key === 'string' && (PROSE_FIELDS.has(key) || key === 'anchors' || key === 'referencedFrom')) continue;
        walk(value, depth + 1);
      }
    }
  };
  walk(data, 0);
  // `prose`: the prose fields alone (a JSON of only them, at the top level of the entry).
  const only: Record<string, unknown> = {};
  for (const key of PROSE_FIELDS) if (key in (data as Record<string, unknown>)) only[key] = (data as Record<string, unknown>)[key];
  const prose = new Set(JSON.stringify(only).match(REFERENCE_PATTERN) ?? []);
  const out: Mentions = { structured, prose, bare };
  mentionCache.set(data, out);
  return out;
}

/**
 * True when the index's edge `from -> to` rests only on a mention in `from`'s
 * description, traps or checks: `to` is named there and in no structured
 * field of the same entry. An edge the entry's own data does not explain at
 * all (it came from a merged contributor or a structural rule) is kept.
 */
export function isProseOnlyEdge(from: SymbolEntry | null | undefined, to: string): boolean {
  if (!from?.data) return false;
  const m = mentionsOf(from.data);
  return m.prose.has(to) && !m.structured.has(to) && !m.bare.has(to.slice(1));
}

// ── Builder ──────────────────────────────────────────────────────────────────

function toRootRelative(rootDir: string, file: string): string | null {
  const abs = path.resolve(rootDir, file);
  const rel = path.relative(path.resolve(rootDir), abs).split(path.sep).join('/');
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

function isScannableFile(file: string): boolean {
  const dot = file.lastIndexOf('.');
  return dot > file.lastIndexOf('/') && IMPORT_EDGE_EXTENSIONS.includes(file.slice(dot));
}

// The test-path rule lives in ./test-path.ts (no imports) so the CLI's gates scan shares it.
export { isTestPath };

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
  const maxDepth = Math.min(Math.max(Math.trunc(Number(opts.depth) || LEDGER_DEFAULT_DEPTH), 1), 5);
  const derived = derive(ctx, opts);
  const { ownership, graph } = derived;

  // ── Resolve the target ──
  let entry: SymbolEntry | null = null;
  let label: string;
  let file: string | undefined;
  let owners: string[] | undefined;
  let focus: string[];
  // Every entry whose traps and checks apply: the symbol, or each component that names the file.
  let ownerEntries: SymbolEntry[] = [];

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
    ownerEntries = [entry];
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
      for (const name of named) {
        const e = getSymbol(ctx.index, name);
        if (e) ownerEntries.push(e);
      }
    } else {
      label = ownership.scopeOf(rel) ?? 'scope:.';
    }
  }

  // ── Recorded edges (the index, untouched) ──
  // Structured fields only: a symbol named in a description, a trap or a check is not an edge.
  const refsTo = (symbol: string): SymbolEntry[] => getReferencesTo(ctx.index, symbol).filter((r) => !isProseOnlyEdge(r, symbol));
  const refsFrom = (symbol: string): SymbolEntry[] => {
    const from = getSymbol(ctx.index, symbol);
    return getReferencesFrom(ctx.index, symbol).filter((r) => !isProseOnlyEdge(from, r.symbol));
  };
  const recordedDirect = entry ? refsTo(entry.symbol) : [];
  const recordedDepends = entry ? refsFrom(entry.symbol) : [];
  const hasRecorded = recordedDirect.length + recordedDepends.length > 0;

  // ── Derived edges ──
  let edgeReason: EdgeReason | undefined;
  let importerFiles: string[] = [];
  const derivedDirect = new Set<string>();
  const derivedDepends = new Set<string>();
  // Components that own a non-test file importing the target: what `impact` counts.
  const importingComponents = new Set<string>();
  // For a file: the components it imports, those that name the imported file before those that name its folder.
  const importedByName: string[] = [];
  const importedByFolder: string[] = [];
  if (!graph) {
    edgeReason = 'import-edges-not-built';
  } else if (focus.length === 0) {
    edgeReason = 'no-owned-files';
  } else {
    const scanned = focus.filter((f) => graph.scanned(f));
    if (scanned.length === 0) {
      // A TS/JS file the scan does not list is new since the scan, not an unscanned language.
      edgeReason = focus.some(isScannableFile) ? 'not-in-scan' : 'language-not-scanned';
    } else {
      const inside = new Set(focus);
      const seen = new Set<string>();
      for (const f of focus) {
        const fOwners = ownership.ownerLabels(f);
        for (const importer of graph.importersOf(f)) {
          if (inside.has(importer)) continue;
          seen.add(importer);
          if (isTestPath(importer)) continue;
          const importerOwners = ownership.ownersOf(importer);
          for (const owner of importerOwners) {
            if (isOwnerEdge(owner, label, importerOwners, fOwners)) importingComponents.add(owner);
          }
        }
      }
      if (file) {
        // One file: its importers' owners and its imports' owners, by the
        // graph's own rule (isOwnerEdge), so co-owners of the file and its
        // importer are not each other's dependents.
        const fileOwners = ownership.ownerLabels(file);
        for (const importer of seen) {
          const importerOwners = ownership.ownerLabels(importer);
          for (const owner of importerOwners) {
            if (isOwnerEdge(owner, label, importerOwners, fileOwners)) derivedDirect.add(owner);
          }
        }
        for (const imported of graph.importsOf(file)) {
          if (imported === file) continue;
          const importedOwners = ownership.ownerLabels(imported);
          for (const owner of importedOwners) {
            if (!isOwnerEdge(label, owner, fileOwners, importedOwners)) continue;
            derivedDepends.add(owner);
            if (owner.startsWith('scope:')) continue;
            const tier = ownership.declaredOf(owner).includes(imported) ? importedByName : importedByFolder;
            if (!tier.includes(owner)) tier.push(owner);
          }
        }
      } else {
        // A symbol: the graph's owner-level edges, the same ones the indirect
        // walk below and the doctor report read.
        for (const owner of graph.dependentsOf(label)) derivedDirect.add(owner);
        for (const owner of graph.dependenciesOf(label)) derivedDepends.add(owner);
      }
      // Source before tests: the capped list should show what breaks, not what checks it.
      importerFiles = [...seen].sort((a, b) => Number(isTestPath(a)) - Number(isTestPath(b)) || (a < b ? -1 : a > b ? 1 : 0));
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
        ...refsTo(s).map((r) => r.symbol),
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
  for (const r of recordedDirect) {
    if (r.type === 'component') importingComponents.add(r.symbol);
  }
  const impactBasis: LedgerImpactBasis = {
    edgeStatus,
    componentDependents: importingComponents.size,
    flowsOrGates: recordedDirect.some((r) => r.type === 'flow' || r.type === 'gate'),
  };
  const impact = ledgerImpact(impactBasis);

  // ── Traps and checks ──
  // A file several components name takes each owner's, in owner order, without repeats.
  const traps: string[] = [];
  let checks: string[] = [];
  const tests: string[] = [];
  const addTo = (list: string[], values: readonly unknown[]): void => {
    for (const v of values) {
      if (typeof v === 'string' && v.trim().length > 0 && !list.includes(v)) list.push(v);
    }
  };
  for (const owner of ownerEntries) {
    const read = readTrapsAndChecks(owner.data);
    addTo(traps, read.traps);
    addTo(checks, read.checks);
    if (owner.data && typeof owner.data === 'object') {
      const declared = (owner.data as Record<string, unknown>).tests;
      addTo(tests, typeof declared === 'string' ? [declared] : Array.isArray(declared) ? declared : []);
    }
  }
  let checksFrom: 'tests' | undefined;
  if (checks.length === 0 && tests.length > 0) {
    checks = tests;
    checksFrom = 'tests';
  }

  // ── Traps of dependencies ──
  // Nearest first. A file: what it imports itself (a component naming the
  // imported file, then one naming its folder), then what only its owning
  // components depend on. A symbol: what its files import, then what is only
  // recorded. A folder scope has no entry and is never followed.
  const viaOwner: string[] = [];
  if (file) {
    for (const owner of ownerEntries) {
      viaOwner.push(...refsFrom(owner.symbol).map((r) => r.symbol));
      if (graph) viaOwner.push(...graph.dependenciesOf(owner.symbol));
    }
  }
  const dependencyOrder = file
    ? [...importedByName, ...importedByFolder, ...viaOwner]
    : [...[...derivedDepends].sort(), ...recordedDepends.map((r) => r.symbol)];
  const own = new Set(ownerEntries.map((e) => e.symbol));
  const shown = new Set(traps);
  const tried = new Set<string>();
  const dependencyTraps: LedgerDependencyTraps[] = [];
  const full = (): boolean => dependencyTraps.length >= LEDGER_DEPENDENCY_CAP;
  /** Reads one candidate's traps into a slot. False when it is not a candidate (seen, the target, a co-owner, a folder). */
  const take = (symbol: string, hops: 1 | 2, via?: string): boolean => {
    if (tried.has(symbol) || own.has(symbol) || symbol === label || symbol.startsWith('scope:')) return false;
    tried.add(symbol);
    const data = getSymbol(ctx.index, symbol)?.data;
    if (!data) return true;
    const fresh: string[] = [];
    for (const trap of readTrapsAndChecks(data).traps) {
      if (fresh.length >= LEDGER_DEPENDENCY_TRAP_CAP) break;
      if (trap.trim().length === 0 || shown.has(trap)) continue;
      shown.add(trap);
      fresh.push(trap);
    }
    if (fresh.length > 0) dependencyTraps.push({ symbol, traps: fresh, hops, ...(via ? { via } : {}) });
    return true;
  };
  for (const symbol of dependencyOrder) {
    if (full()) break;
    take(symbol, 1);
  }
  // Second hop, only into the slots the direct dependencies left free: what
  // each direct dependency depends on (its imports, then what it records), in
  // the same order. It stops at a full list or LEDGER_SECOND_HOP_CANDIDATES
  // entries read, and never goes on to a third hop.
  if (!full()) {
    let examined = 0;
    secondHop: for (const near of [...tried]) {
      const next = [
        ...(graph ? graph.dependenciesOf(near) : []),
        ...refsFrom(near).map((r) => r.symbol),
      ];
      for (const symbol of next) {
        if (full() || examined >= LEDGER_SECOND_HOP_CANDIDATES) break secondHop;
        if (take(symbol, 2, near)) examined++;
      }
    }
  }

  // ── Review scope: facts and next steps, in the tool's own words ──
  const reviewScope: string[] = [];
  const reindexHint =
    edgeReason === 'not-in-scan' || edgeReason === 'import-edges-not-built'
      ? ' Run `paradigm reindex` to refresh the import scan.'
      : '';
  if (edgeStatus === 'none') {
    reviewScope.push(
      `No edges recorded for this symbol and none derived (\`${edgeReason}\`). This is not evidence that nothing depends on it. Search for usages before changing its interface.${reindexHint}`,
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
        `Recorded edges only: none could be derived from imports (\`${edgeReason}\`). Search for usages before changing its interface.${reindexHint}`,
      );
    }
  }

  // ── Obligations (9.0): the one function the brief and ripple share ──
  let obligations: ObligationList | undefined;
  try {
    const list = obligationsFor(ctx, file ? { files: [file] } : { symbol: label }, {
      buildMap: opts.buildMap ?? opts.buildEdges ?? true,
      fallbackOwners: (f) => ownership.ownersOf(f),
      cap: LEDGER_OBLIGATION_CAP,
    });
    if (list.total > 0 || list.unknown.length > 0) obligations = list;
  } catch {
    // The map is an addition: a slice is still a slice without it.
  }

  const declared = file ? [file] : ownership.declaredOf(label);
  const slice: LedgerSlice = {
    symbol: label,
    type: entry ? entry.type : 'scope',
    ...(file ? { file } : {}),
    ...(file && isTestPath(file) ? { testFile: true as const } : {}),
    ...(owners ? { owners } : {}),
    files: declared.slice(0, FILES_CAP),
    edgeStatus,
    ...(edgeReason ? { edgeReason } : {}),
    impact,
    analysis: {
      directlyAffected: directlyAffected.slice(0, LEDGER_EDGE_CAP),
      indirectlyAffected: indirect.slice(0, LEDGER_INDIRECT_CAP),
      dependsOn: dependsOn.slice(0, LEDGER_EDGE_CAP),
      importers: {
        count: importerFiles.length,
        files: importerFiles.slice(0, LEDGER_IMPORTER_CAP),
        ...(importerFiles.length > LEDGER_IMPORTER_CAP ? { truncated: true as const } : {}),
      },
    },
    traps: traps.slice(0, LEDGER_TRAP_CAP),
    checks: checks.slice(0, LEDGER_CHECK_CAP),
    ...(checksFrom ? { checksFrom } : {}),
    ...(dependencyTraps.length > 0 ? { dependencyTraps } : {}),
    ...(opts.includeDescription && entry?.description ? { description: entry.description } : {}),
    ...(obligations ? { obligations } : {}),
    summary: {
      directCount: directlyAffected.length,
      componentDependents: importingComponents.size,
      indirectCount: indirect.length,
      totalAffected,
      dependsOnCount: dependsOn.length,
      levelsAnalyzed: maxDepth,
    },
    reviewScope,
  };
  return { ok: true, slice, entry, impactBasis };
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
