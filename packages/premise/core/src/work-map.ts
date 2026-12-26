/**
 * #work-map: the two-way map between symbols, files, ways in and checks,
 * `.paradigm/map.json` (generated, gitignored; Paradigm 9.0, spec B and C).
 *
 * buildWorkMap joins four derivations into one file, written by
 * `paradigm reindex` beside the import scan:
 *
 *   - ownership, both ways. A source file belongs to the component that names
 *     it by a path key (`explicit`, the 8.5 rule of #import-edges); else to
 *     the component that names no file and whose id, kebab-normalised, equals
 *     the basename of exactly one source file under its .purpose directory
 *     (`derived-name`); else to its folder (`folder`); else to nobody
 *     (`noLedger`). Each component gets the matching state.
 *   - ways in (#ways-in), attached to the component that owns the entered
 *     file, to the gates a route names, and to each flow whose steps include
 *     one of those; plus the `ways_in` a .purpose records by hand.
 *   - the check map (#check-tags): obligation to the test files tagged with
 *     it, and test file to the obligations it claims.
 *   - the obligations each symbol really has (symbolObligations), which is
 *     the rule a tag is validated against and the rule obligationsFor counts.
 *
 * It also lists what a tag cannot fix (the worklist kinds) and the test files
 * a person might judge removable (#prune-candidates). Nothing in this module
 * or any caller of it deletes, tags or edits a test.
 *
 * Whether a tagged check VERIFIES or PRESERVES is derived here and never
 * written by anyone: it verifies only when the obligation is a situation whose
 * expectation source is `confirmed` or `real-case`.
 *
 * Bound: every path is root-relative and comes from the caller's file list;
 * the scanners never follow a symbolic link; a persisted map is shape-checked
 * on read (isMapFile) and one that names a path outside the root is refused.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  GENERATED_FILE_MAX_BYTES,
  projectOf,
  readProjectText,
  readSituations,
  readWaysIn,
  readTrapsAndChecks,
  isBelievedSource,
  type Medium,
  type Situation,
  type ExpectationSource,
} from '@a-company/purpose-core';
import type { SymbolEntry } from './types.js';
import { buildFileOwnership, declaredPathCandidates, declaredPathsOf, type FileOwnership } from './import-edges.js';
import { parseCheckCommand } from './check-commands.js';
import { derivePruneCandidates, scanTestSignals, type PruneResult } from './prune-candidates.js';
import { scanWaysIn, type DerivedWayIn, type WaysInScan } from './ways-in.js';
import {
  scanCheckTags,
  validateCheckTags,
  obligationKey,
  type CheckFileEntry,
  type InvalidCheckTag,
  type TagTarget,
} from './check-tags.js';

/** Where the map is kept, relative to the project root. Generated, gitignored. */
export const MAP_FILE = '.paradigm/map.json';

/** Extensions counted as source: what a component can own. */
export const MAP_SOURCE_EXTENSIONS: readonly string[] = Object.freeze([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'rb', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php',
  'scala', 'dart', 'vue', 'svelte', 'astro', 'sh', 'bash', 'zsh', 'sql', 'ex', 'exs', 'lua', 'm', 'mm',
]);
const SOURCE_EXT_SET: ReadonlySet<string> = new Set(MAP_SOURCE_EXTENSIONS);

/** Ways in a flow takes from its steps, kept in the map; `derivedMore` counts the rest. */
export const MAP_FLOW_DERIVED_CAP = 50;
/** Invalid tags kept in the map; `stats.tags.invalid` is the full count. */
export const MAP_INVALID_TAG_CAP = 500;

export type FileOwnerHow = 'explicit' | 'derived-name' | 'folder';
/** How far the ledger reaches a component: it names a file, a file is found by its name, only its folder is known, or nothing is. */
export type ComponentOwnership = 'explicit' | 'derived-name' | 'folder' | 'none';

export interface MapOwner {
  /** A component, or `scope:<dir>` when `how` is `folder`. */
  symbol: string;
  how: FileOwnerHow;
  /** Other components that own the file the same way. */
  also?: string[];
}

export interface MapWaysIn {
  /** Found by the scan. Sorted. */
  derived: string[];
  /** Written in the symbol's `ways_in`. In written order. */
  recorded: string[];
  /** A flow only: ways in left out of `derived` by MAP_FLOW_DERIVED_CAP. */
  derivedMore?: number;
}

/**
 * A derived item for a person or an agent to act on: the shape of the migrate
 * worklist (`paradigm migrate --worklist`), so its derived kinds can be read
 * straight from the map. Five kinds are derived here:
 *
 *   - `flow-no-situation`: a declared flow with no situation, so nothing says
 *     what it should produce;
 *   - `refusal-no-gate`: access is refused somewhere no gate symbol names. Only
 *     what a machine can see: a requireGate or checkGate call in TS/JS, given
 *     a gate name as a string literal, whose gate is not declared, and a
 *     portal.yaml route with no gate.
 *     A refusal that exists only as a test title or an assertion is not seen.
 *   - `tag-invalid`: a `@covers` or `@keeps` line that names nothing real, one
 *     item per tag, with its file and line;
 *   - `prune-candidate`: a test file for a person to judge (#prune-candidates).
 *     No tool acts on it;
 *   - `file-no-owner`: source files no component owns, one item per folder
 *     (the folder of the covering .purpose, or the top-level folder when no
 *     .purpose is above the file), so hundreds of files are a few dozen items.
 */
export interface WorklistItem {
  /** `<kind>:<target>`. */
  id: string;
  kind: string;
  /** A symbol, or a way in (`http:GET /x`). */
  target: string;
  why: string;
  /** Who should do it (an agent role). */
  role?: string;
  /** Where the fix is written or the finding sits, relative to the root. */
  file?: string;
}

/** Worklist items kept in the map; `stats.worklist` has the full counts by kind. */
export const MAP_WORKLIST_CAP = 500;

export interface MapStats {
  /** Source files looked at (tests and fixtures left out). */
  files: number;
  ms: number;
  owners: { explicit: number; derivedName: number; folder: number; none: number };
  components: { total: number; explicit: number; derivedName: number; folder: number; none: number };
  waysIn: {
    derived: number;
    byKind: Record<'http' | 'cli' | 'mcp' | 'hook', number>;
    /** Ways in written by hand, and how many symbols carry at least one. */
    recorded: number;
    symbolsRecorded: number;
    flows: number;
    /** Flows with no `ways_in` written. */
    flowsNoneRecorded: number;
    /** Of those, flows with none derived through their steps either. */
    flowsNoneDerived: number;
  };
  /** `claimed`: situations written `confirmed` or `real-case` with no ruling behind them; they are counted in `assumed`. Absent when none, or when the builder had no ruling records. */
  situations: { total: number; confirmed: number; realCase: number; assumed: number; ignored: number; flows: number; flowsWithNone: number; claimed?: number };
  obligations: { total: number; verifies: number; preserves: number; noneTagged: number };
  tags: { testFiles: number; taggedFiles: number; valid: number; invalid: number; keeps: number; skippedFiles: number };
  /** Obligations with a way in whose only tagged checks call the handler directly (`behind`). Counted inside `preserves`. */
  handlerOnly: number;
  /** Derived worklist items by kind, before the cap. A kind with no item is absent. */
  worklist: Record<string, number>;
}

export interface MapFile {
  version: 1;
  generatedAt: string;
  /** Source file to its owner. A file with no .purpose above it is in `noLedger` instead. */
  owners: Record<string, MapOwner>;
  /** Source files no .purpose covers at all. Sorted. */
  noLedger: string[];
  /** Declared component to how far the ledger reaches it. */
  components: Record<string, ComponentOwnership>;
  /** Symbol (component, flow, gate) to its ways in. A symbol with neither is absent. */
  waysIn: Record<string, MapWaysIn>;
  /** Every derived way in with the file it enters. */
  waysInFound: DerivedWayIn[];
  /** What the ways-in scan does not see, in plain words. */
  waysInNotScanned: string[];
  checks: {
    /** Obligation key to the test files tagged with it. For an obligation with a way in: the files that go through the real entry. */
    byObligation: Record<string, string[]>;
    /** Obligation key to the test files that reach it only behind its way in (the handler called directly). */
    behind: Record<string, string[]>;
    /** Test file to what it claims. */
    byFile: Record<string, CheckFileEntry & { role: CheckRole }>;
    /** Tags that name nothing real, with file and line. At most MAP_INVALID_TAG_CAP. */
    invalid: InvalidCheckTag[];
    /**
     * The obligation keys whose expectation is BELIEVED: a situation whose source is `confirmed` or
     * `real-case` AND, when the builder was given `ruledSituation`, that a person's ruling backs.
     * A check tagged to one of these verifies; every other tagged check preserves. Readers that
     * decide verifies/preserves from a spec read this list, never the `source` word alone.
     * Absent in a map built before this field existed: nothing is believed until it is rebuilt.
     */
    believed?: string[];
  };
  worklist: WorklistItem[];
  /**
   * Test files a person might judge removable, with what was held back and
   * why (#prune-candidates). Absent in a map written before this field
   * existed: a reader that needs it builds the map again.
   */
  prune?: PruneResult;
  stats: MapStats;
}

/**
 * What a tagged test file does. `verifies`: at least one of its tags names a
 * situation whose expectation is `confirmed` or `real-case`, and reaches it
 * through the real entry (`via`, or no way in), not `behind` it. `preserves`: it
 * has valid tags and none of that kind. `keeps`: only a `@keeps` reason.
 */
export type CheckRole = 'verifies' | 'preserves' | 'keeps';

// ── The obligations a symbol has ─────────────────────────────────────────────

export interface ObligationSpec {
  symbol: string;
  /** `round-trip`, `steps`, `allowed`, `refused`, `observed`, `entry`, or a situation id. */
  name: string;
  via?: string;
  key: string;
  /** Where the outcome shows: a situation's first expectation, or the kind's own medium. */
  medium?: Medium;
  /** A situation's mediums when it has more than one expectation. */
  mediums?: Medium[];
  /** Set when the obligation is a situation: where its expectation came from. */
  source?: ExpectationSource;
}

/** The names an obligation can take that are not situation ids. A situation with one of these ids is not an obligation. */
export const RESERVED_OBLIGATION_NAMES: readonly string[] = Object.freeze(['round-trip', 'steps', 'allowed', 'refused', 'observed', 'entry', 'respected']);

/**
 * The obligations of one declared symbol (spec B4):
 *
 *   - a component: `round-trip`;
 *   - a flow: `steps`;
 *   - a gate: `allowed` and `refused`;
 *   - a signal: `observed`;
 *   - a component or flow: one per situation, and when the symbol records
 *     ways in, one per situation per recorded way in (`<id> via <way-in>`);
 *   - a way in: `entry via <way-in>`, for each recorded way in of a symbol
 *     with no situation, and for each way in derived for a component.
 *
 * A flow's derived ways in (reached through its steps) are not obligations:
 * they belong to the components and gates that own them. An undeclared
 * symbol and an aspect have none.
 */
export function symbolObligations(entry: SymbolEntry, ways?: MapWaysIn): ObligationSpec[] {
  if (entry.declared === false) return [];
  const symbol = entry.symbol;
  const spec = (name: string, medium?: Medium, via?: string, extra: Partial<ObligationSpec> = {}): ObligationSpec => ({
    symbol,
    name,
    ...(via ? { via } : {}),
    key: obligationKey(symbol, name, via),
    ...(medium ? { medium } : {}),
    ...extra,
  });
  if (entry.type === 'gate') return [spec('allowed', 'access'), spec('refused', 'access')];
  if (entry.type === 'signal') return [spec('observed', 'message')];
  if (entry.type !== 'component' && entry.type !== 'flow') return [];

  const out: ObligationSpec[] = [entry.type === 'component' ? spec('round-trip', 'program') : spec('steps', 'program')];
  const recorded = ways?.recorded ?? readWaysIn(entry.data).waysIn;
  const situations: Situation[] = readSituations(entry.data).situations.filter((s) => !RESERVED_OBLIGATION_NAMES.includes(s.id));
  for (const s of situations) {
    const mediums = [...new Set(s.expect.map((e) => e.medium))];
    const extra: Partial<ObligationSpec> = { source: s.source, ...(mediums.length > 1 ? { mediums } : {}) };
    if (recorded.length === 0) out.push(spec(s.id, mediums[0], undefined, extra));
    else for (const way of recorded) out.push(spec(s.id, mediums[0], way, extra));
  }
  const entries = new Set<string>(situations.length === 0 ? recorded : []);
  if (entry.type === 'component') for (const way of ways?.derived ?? []) if (!recorded.includes(way)) entries.add(way);
  for (const way of entries) out.push(spec('entry', undefined, way));
  return out;
}

/** What a tag may name on a symbol, from its obligations. */
export function tagTargetOf(specs: readonly ObligationSpec[]): TagTarget {
  const keys = new Set<string>();
  const names = new Set<string>();
  const viaNames = new Set<string>();
  const waysIn: string[] = [];
  for (const s of specs) {
    keys.add(s.key);
    names.add(s.name);
    if (s.via) {
      viaNames.add(s.name);
      if (!waysIn.includes(s.via)) waysIn.push(s.via);
    }
  }
  return { keys, names, viaNames, waysIn };
}

// ── Ownership ────────────────────────────────────────────────────────────────

/** A symbol id or a file stem in kebab-case: `BriefIndex`, `brief_index`, `brief.index` and `#brief-index` all read `brief-index`. */
export function kebabName(name: string): string {
  return name
    .replace(/^[#$^!~]+/, '')
    .slice(0, 200)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

/** The kebab name of a file: its basename without the last extension. */
export function kebabFileName(rel: string): string {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return kebabName(dot > 0 ? base.slice(0, dot) : base);
}

/** True for a file the map counts as source: a code extension, by name. */
export function isMapSourceFile(rel: string): boolean {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 && SOURCE_EXT_SET.has(base.slice(dot + 1).toLowerCase()) && !base.endsWith('.d.ts');
}

/**
 * True for a hook script Paradigm installed into a project (`.claude/hooks/paradigm-*`,
 * `.cursor/hooks/paradigm-*`): generated, refreshed by `paradigm hooks install`,
 * and not the project's source, so it is never counted as a file nobody owns.
 */
export function isInstalledHookScript(rel: string): boolean {
  return /(?:^|\/)\.(?:claude|cursor)\/hooks\/paradigm-[^/]+$/.test(rel);
}

function isComponent(entry: SymbolEntry): boolean {
  return entry.type === 'component' && entry.source === 'purpose' && entry.declared !== false;
}

function relDir(root: string, filePath: string): string | null {
  const rel = path.relative(root, path.dirname(path.resolve(root, filePath))).split(path.sep).join('/');
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
    // A symlinked root (`/tmp` and `/private/tmp`) names the same folder two ways.
    try {
      const real = path.relative(fs.realpathSync(root), fs.realpathSync(path.dirname(filePath))).split(path.sep).join('/');
      return real === '..' || real.startsWith('../') || path.isAbsolute(real) ? null : real;
    } catch {
      return null;
    }
  }
  return rel;
}

export interface DerivedOwnership {
  owners: Record<string, MapOwner>;
  noLedger: string[];
  components: Record<string, ComponentOwnership>;
  /** The component(s) a file belongs to, explicit or by name. Empty for a folder-only file. */
  componentsOf(file: string): string[];
  /** The ONE component a way in answered by this file belongs to: `owners[file].symbol`, explicit or by name. Null for a folder-only file. */
  ownerOf(file: string): string | null;
}

/**
 * Ownership both ways for `sourceFiles`, from the 8.5 map (`ownership`) plus
 * the derived-name rule. `symbols` is the aggregation's symbol list.
 */
export function deriveOwnership(
  rootDir: string,
  symbols: readonly SymbolEntry[],
  ownership: FileOwnership,
  sourceFiles: readonly string[],
): DerivedOwnership {
  const root = path.resolve(rootDir);
  const byKebab = new Map<string, string[]>();
  for (const f of sourceFiles) {
    const k = kebabFileName(f);
    if (!k) continue;
    const list = byKebab.get(k);
    if (list) list.push(f);
    else byKebab.set(k, [f]);
  }

  const components: Record<string, ComponentOwnership> = {};
  const derived = new Map<string, string[]>();
  const pendingFolder: Array<{ symbol: string; dir: string }> = [];
  for (const entry of symbols) {
    if (!isComponent(entry)) continue;
    if (ownership.filesOf(entry.symbol).length > 0) {
      components[entry.symbol] = 'explicit';
      continue;
    }
    const dir = relDir(root, entry.filePath);
    if (dir === null) {
      components[entry.symbol] = 'none';
      continue;
    }
    const under = (byKebab.get(kebabName(entry.symbol)) ?? []).filter((f) => dir === '' || f.startsWith(`${dir}/`));
    // Exactly one file of that name, and no component already names it.
    if (under.length === 1 && ownership.ownersOf(under[0]).length === 0) {
      components[entry.symbol] = 'derived-name';
      const list = derived.get(under[0]);
      if (list) list.push(entry.symbol);
      else derived.set(under[0], [entry.symbol]);
    } else {
      pendingFolder.push({ symbol: entry.symbol, dir });
    }
  }

  const owners: Record<string, MapOwner> = {};
  const noLedger: string[] = [];
  const dirsWithSource = new Set<string>(['']);
  for (const f of sourceFiles) {
    let slash = f.lastIndexOf('/');
    while (slash !== -1) {
      const dir = f.slice(0, slash);
      if (dirsWithSource.has(dir)) break;
      dirsWithSource.add(dir);
      slash = dir.lastIndexOf('/');
    }
    const named = ownership.ownersOf(f);
    if (named.length > 0) {
      owners[f] = { symbol: named[0], how: 'explicit', ...(named.length > 1 ? { also: named.slice(1) } : {}) };
      continue;
    }
    const byName = derived.get(f);
    if (byName) {
      byName.sort();
      owners[f] = { symbol: byName[0], how: 'derived-name', ...(byName.length > 1 ? { also: byName.slice(1) } : {}) };
      continue;
    }
    const scope = ownership.scopeOf(f);
    if (scope) owners[f] = { symbol: scope, how: 'folder' };
    else noLedger.push(f);
  }
  for (const p of pendingFolder) {
    components[p.symbol] = sourceFiles.length > 0 && dirsWithSource.has(p.dir) ? 'folder' : 'none';
  }

  return {
    owners,
    noLedger: noLedger.sort(),
    components,
    componentsOf: (file) => {
      const o = owners[file];
      return o && o.how !== 'folder' ? [o.symbol, ...(o.also ?? [])] : [];
    },
    ownerOf: (file) => {
      const o = owners[file];
      return o && o.how !== 'folder' ? o.symbol : null;
    },
  };
}

// ── The map ──────────────────────────────────────────────────────────────────

export interface BuildWorkMapInput {
  rootDir: string;
  /** The aggregation's symbols (canonical entries, with `references`). */
  symbols: readonly SymbolEntry[];
  /** The aggregation's .purpose paths (absolute). */
  purposeFiles: readonly string[];
  /** The project file list: root-relative, forward slashes. */
  files: readonly string[];
  /** The one test-path rule. Test files are scanned for tags and are not source. */
  isTest: (file: string) => boolean;
  /** Test data: neither source nor a check. */
  isFixture?: (file: string) => boolean;
  /**
   * File to the project files it imports (the 8.5 import scan's `files`).
   * Without it no untagged test file can be told from the only check on its
   * code, so none is listed as a prune candidate and the count says why.
   */
  imports?: Readonly<Record<string, readonly string[]>> | null;
  /**
   * Whether a person's ruling backs this situation's `confirmed` or `real-case` source (the caller
   * reads its ruling records, which live outside the repository). A `.purpose` file is a file anyone
   * who can write in the repository can edit, so the word alone is a claim: with this given, a
   * believed source with no ruling is counted and treated as `assumed` (`stats.situations.claimed`
   * says how many). Not given (a caller with no ruling records, such as this package's own tests):
   * the source is taken as written.
   */
  ruledSituation?: (symbol: string, situation: Situation) => boolean;
  now?: Date;
}

export interface WorkMapBuild {
  map: MapFile;
  waysInScan: WaysInScan;
}

function sortedUnique(list: readonly string[]): string[] {
  return [...new Set(list)].sort();
}

/** Bytes of package scripts and workflow text read to see which test files they name. */
const RUNNER_TEXT_MAX = 512 * 1024;
const RUNNER_FILE_MAX = 256 * 1024;

/** The `scripts` of every package.json and the text of every CI workflow in the file list, as one string. Never follows a symbolic link. */
function readRunnerText(root: string, files: readonly string[]): string {
  let text = '';
  for (const rel of files) {
    if (text.length >= RUNNER_TEXT_MAX) break;
    const isPackage = rel === 'package.json' || rel.endsWith('/package.json');
    const isWorkflow = rel.startsWith('.github/workflows/') && /\.ya?ml$/.test(rel);
    if (!isPackage && !isWorkflow) continue;
    try {
      const abs = path.join(root, rel);
      const st = fs.lstatSync(abs);
      if (!st.isFile() || st.size > RUNNER_FILE_MAX) continue;
      const raw = readProjectText(abs, root, { maxBytes: RUNNER_FILE_MAX });
      if (isWorkflow) text += `${raw}\n`;
      else {
        const scripts = (JSON.parse(raw) as { scripts?: unknown }).scripts;
        if (scripts && typeof scripts === 'object') for (const v of Object.values(scripts)) if (typeof v === 'string') text += `${v}\n`;
      }
    } catch {
      // unreadable or not JSON: it names nothing
    }
  }
  return text.slice(0, RUNNER_TEXT_MAX);
}

/** Build the map in memory. Reads source and test files; writes nothing. */
export function buildWorkMap(input: BuildWorkMapInput): WorkMapBuild {
  const started = Date.now();
  const root = path.resolve(input.rootDir);
  const isFixture = input.isFixture ?? (() => false);
  const sourceFiles: string[] = [];
  const testFiles: string[] = [];
  for (const f of input.files) {
    if (isFixture(f)) continue;
    if (input.isTest(f)) testFiles.push(f);
    else if (isMapSourceFile(f) && !isInstalledHookScript(f)) sourceFiles.push(f);
  }

  // ── Ownership ──
  const ownership = buildFileOwnership(root, input.symbols, input.purposeFiles, input.files);
  const owned = deriveOwnership(root, input.symbols, ownership, sourceFiles);
  const ownerCounts = { explicit: 0, derivedName: 0, folder: 0, none: owned.noLedger.length };
  for (const o of Object.values(owned.owners)) {
    if (o.how === 'explicit') ownerCounts.explicit++;
    else if (o.how === 'derived-name') ownerCounts.derivedName++;
    else ownerCounts.folder++;
  }
  const componentCounts = { total: 0, explicit: 0, derivedName: 0, folder: 0, none: 0 };
  for (const state of Object.values(owned.components)) {
    componentCounts.total++;
    if (state === 'explicit') componentCounts.explicit++;
    else if (state === 'derived-name') componentCounts.derivedName++;
    else if (state === 'folder') componentCounts.folder++;
    else componentCounts.none++;
  }

  // ── Ways in ──
  const waysInScan = scanWaysIn(root, input.files, { skip: (f) => isFixture(f) || input.isTest(f) });
  const derivedBy = new Map<string, Set<string>>();
  const attach = (symbol: string, way: string): void => {
    const set = derivedBy.get(symbol);
    if (set) set.add(way);
    else derivedBy.set(symbol, new Set([way]));
  };
  for (const w of waysInScan.found) {
    // The file that answers the way in (a route's handler, a command's imported action, a hook script's source)
    // decides the owner when a component owns it; otherwise the file that declares or registers it does, as before.
    // A way in belongs to ONE component: the first owner of that file by the ownership precedence (`owners[file].symbol`).
    // Every other component that also lists the file (`also`) does not get the obligation: eleven components naming
    // one command file made `cli:doctor` eleven obligations.
    const owner = (w.handler ? owned.ownerOf(w.handler) : null) ?? owned.ownerOf(w.file);
    if (owner) attach(owner, w.id);
    for (const gate of w.gates ?? []) attach(gate, w.id);
  }

  const waysIn: Record<string, MapWaysIn> = {};
  const bySymbol = new Map<string, SymbolEntry>();
  let recordedCount = 0;
  let symbolsRecorded = 0;
  const situationStats: MapStats['situations'] = { total: 0, confirmed: 0, realCase: 0, assumed: 0, ignored: 0, flows: 0, flowsWithNone: 0 };
  /** `<symbol>\0<situation id>` of each situation that claims a believed source no ruling backs. */
  const claimedOnly = new Set<string>();
  const flowStats = { flows: 0, flowsNoneRecorded: 0, flowsNoneDerived: 0 };
  const declared = input.symbols.filter((s) => s.declared !== false);
  for (const entry of declared) bySymbol.set(entry.symbol, entry);
  for (const entry of declared) {
    if (entry.type !== 'component' && entry.type !== 'flow' && entry.type !== 'gate') continue;
    const recorded = entry.type === 'gate' ? [] : readWaysIn(entry.data).waysIn;
    let derived = sortedUnique([...(derivedBy.get(entry.symbol) ?? [])]);
    let derivedMore = 0;
    if (entry.type === 'flow') {
      // A flow is entered where its steps are: the ways in of the components and gates it names.
      const viaSteps = new Set<string>();
      for (const ref of entry.references ?? []) {
        const target = bySymbol.get(ref);
        if (!target || (target.type !== 'component' && target.type !== 'gate')) continue;
        for (const way of derivedBy.get(ref) ?? []) viaSteps.add(way);
      }
      const all = [...viaSteps].sort();
      derived = all.slice(0, MAP_FLOW_DERIVED_CAP);
      derivedMore = all.length - derived.length;
      flowStats.flows++;
      if (recorded.length === 0) {
        flowStats.flowsNoneRecorded++;
        if (all.length === 0) flowStats.flowsNoneDerived++;
      }
    }
    if (recorded.length > 0) {
      recordedCount += recorded.length;
      symbolsRecorded++;
    }
    if (derived.length > 0 || recorded.length > 0) {
      waysIn[entry.symbol] = { derived, recorded, ...(derivedMore > 0 ? { derivedMore } : {}) };
    }
    if (entry.type !== 'gate') {
      const read = readSituations(entry.data);
      situationStats.total += read.situations.length;
      situationStats.ignored += read.ignored.length;
      for (const s of read.situations) {
        if (isBelievedSource(s.source) && input.ruledSituation && !input.ruledSituation(entry.symbol, s)) {
          // claimed, not ruled: read as assumed
          claimedOnly.add(`${entry.symbol}\0${s.id}`);
          situationStats.assumed++;
          situationStats.claimed = (situationStats.claimed ?? 0) + 1;
        } else if (s.source === 'confirmed') situationStats.confirmed++;
        else if (s.source === 'real-case') situationStats.realCase++;
        else situationStats.assumed++;
      }
      if (entry.type === 'flow') {
        situationStats.flows++;
        if (read.situations.length === 0) situationStats.flowsWithNone++;
      }
    }
  }

  // ── Obligations, and the tags held against them ──
  const specsOf = new Map<string, ObligationSpec[]>();
  const believed = new Set<string>();
  let obligationTotal = 0;
  for (const entry of declared) {
    const specs = symbolObligations(entry, waysIn[entry.symbol]);
    if (specs.length === 0) continue;
    specsOf.set(entry.symbol, specs);
    obligationTotal += specs.length;
    for (const s of specs) if (s.source && isBelievedSource(s.source) && !claimedOnly.has(`${s.symbol}\0${s.name}`)) believed.add(s.key);
  }
  const targets = new Map<string, TagTarget>();
  const scan = scanCheckTags(root, testFiles);
  const validated = validateCheckTags(
    scan,
    (symbol) => {
      const specs = specsOf.get(symbol);
      if (!specs) return bySymbol.has(symbol) ? tagTargetOf([]) : null;
      let t = targets.get(symbol);
      if (!t) targets.set(symbol, (t = tagTargetOf(specs)));
      return t;
    },
    MAP_INVALID_TAG_CAP,
  );
  const byFile: MapFile['checks']['byFile'] = {};
  let keeps = 0;
  for (const [file, entry] of Object.entries(validated.byFile)) {
    if (entry.keeps) keeps++;
    // A key reached only behind its way in preserves at most, whatever its source: the real entry was not exercised.
    const role: CheckRole = entry.covers.some((k) => believed.has(k) && !entry.behind?.includes(k)) ? 'verifies' : entry.covers.length > 0 ? 'preserves' : 'keeps';
    byFile[file] = { ...entry, role };
  }
  let verifies = 0;
  let preserves = 0;
  let handlerOnly = 0;
  for (const key of Object.keys(validated.byObligation)) {
    if (believed.has(key)) verifies++;
    else preserves++;
  }
  // The handler was called, the way in was not used: a preserving check at most.
  for (const key of Object.keys(validated.behind)) {
    if (validated.byObligation[key]) continue;
    preserves++;
    handlerOnly++;
  }

  // ── Worklist: what a tag cannot fix ──
  const worklistAll: WorklistItem[] = [];
  const relPurpose = (entry: SymbolEntry): string | undefined => {
    const dir = relDir(root, entry.filePath);
    return dir === null ? undefined : `${dir ? `${dir}/` : ''}${path.basename(entry.filePath)}`;
  };
  for (const entry of declared) {
    if (entry.type !== 'flow' || entry.source !== 'purpose') continue;
    if (readSituations(entry.data).situations.length > 0) continue;
    const file = relPurpose(entry);
    worklistAll.push({
      id: `flow-no-situation:${entry.symbol}`,
      kind: 'flow-no-situation',
      target: entry.symbol,
      why: 'No situation is recorded for this flow, so nothing says what it should produce and no check can verify it.',
      role: 'architect',
      ...(file ? { file } : {}),
    });
  }
  const flaggedGates = new Set<string>();
  for (const call of waysInScan.gateCalls) {
    if (bySymbol.has(call.gate) || flaggedGates.has(call.gate)) continue;
    flaggedGates.add(call.gate);
    worklistAll.push({
      id: `refusal-no-gate:${call.gate}`,
      kind: 'refusal-no-gate',
      target: call.gate,
      why: `Code checks ${call.gate} (line ${call.line}) and no gate of that name is declared, so no allowed or refused case can be derived for it.`,
      role: 'security',
      file: call.file,
    });
  }
  for (const w of waysInScan.found) {
    if (w.kind !== 'http' || (w.gates?.length ?? 0) > 0) continue;
    worklistAll.push({
      id: `refusal-no-gate:${w.id}`,
      kind: 'refusal-no-gate',
      target: w.id,
      why: 'This route is listed with no gate, so no allowed or refused case can be derived for it. Name its gate, or record that it is open.',
      role: 'security',
      file: w.file,
    });
  }
  // ── Tags that name nothing real ──
  for (const tag of validated.invalid) {
    worklistAll.push({
      id: `tag-invalid:${tag.file}:${tag.line}`,
      kind: 'tag-invalid',
      target: `${tag.file}:${tag.line}`,
      why: `${tag.issue}: ${tag.text}${tag.hint ? ` (${tag.hint})` : ''}. The tag is not counted until it names an obligation its symbol has.`,
      role: 'tester',
      file: tag.file,
    });
  }

  // ── Prune candidates: listed for a person, never acted on ──
  const testSet = new Set(testFiles);
  const named = new Set<string>();
  for (const entry of declared) {
    if (entry.source !== 'purpose') continue;
    const dir = relDir(root, entry.filePath);
    if (dir === null) continue;
    const name = (candidate: string): void => {
      if (testSet.has(candidate)) named.add(candidate);
      // A folder named in `tests:` names every test file under it.
      else for (const f of testFiles) if (f.startsWith(`${candidate}/`)) named.add(f);
    };
    for (const raw of declaredPathsOf(entry.data, ['tests', 'test'])) {
      if (/\s/.test(raw.trim())) continue;
      for (const candidate of declaredPathCandidates(dir || '.', raw)) name(candidate);
    }
    for (const command of readTrapsAndChecks(entry.data).checks) {
      for (const from of dir ? ['', dir] : ['']) for (const f of parseCheckCommand(command, from).files) if (testSet.has(f)) named.add(f);
    }
  }
  // A package script or a CI workflow that names a test file by its file name runs it.
  const runnerText = readRunnerText(root, input.files);
  if (runnerText) {
    for (const f of testFiles) {
      if (named.has(f)) continue;
      const base = f.slice(f.lastIndexOf('/') + 1);
      if (base.length >= 6 && runnerText.includes(base)) named.add(f);
    }
  }
  const sourceSet = new Set(sourceFiles);
  const prune = derivePruneCandidates({
    testFiles,
    byFile: validated.byFile,
    believed,
    signals: scanTestSignals(root, testFiles),
    named,
    imports: input.imports ?? null,
    componentsOf: owned.componentsOf,
    isSource: (f) => sourceSet.has(f),
  });
  for (const c of prune.candidates) {
    worklistAll.push({ id: `prune-candidate:${c.file}`, kind: 'prune-candidate', target: c.file, why: c.why, role: 'tester', file: c.file });
  }

  // ── Files nobody owns, by folder ──
  const unowned = new Map<string, { files: string[]; ledger: boolean }>();
  const unownedIn = (dir: string, file: string, ledger: boolean): void => {
    const group = unowned.get(dir);
    if (group) group.files.push(file);
    else unowned.set(dir, { files: [file], ledger });
  };
  for (const [file, owner] of Object.entries(owned.owners)) {
    if (owner.how === 'folder') unownedIn(owner.symbol.startsWith('scope:') ? owner.symbol.slice('scope:'.length) || '.' : '.', file, true);
  }
  // No .purpose above them: one item per top-level folder, so a project with no ledger gets a handful.
  for (const file of owned.noLedger) {
    const slash = file.indexOf('/');
    unownedIn(slash === -1 ? '.' : file.slice(0, slash), file, false);
  }
  for (const dir of [...unowned.keys()].sort()) {
    const group = unowned.get(dir)!;
    group.files.sort();
    const n = group.files.length;
    const names = group.files.slice(0, 3).map((f) => f.slice(f.lastIndexOf('/') + 1)).join(', ');
    worklistAll.push({
      id: `file-no-owner:${dir}`,
      kind: 'file-no-owner',
      target: dir,
      why:
        `${n} source file${n === 1 ? '' : 's'} under this folder ${n === 1 ? 'is' : 'are'} named by no component (${names}${n > 3 ? `, and ${n - 3} more` : ''}). ` +
        (group.ledger
          ? `The ledger reaches ${n === 1 ? 'it' : 'them'} only by folder, so a change there has no obligations to show. Name each in a component's path, or add the component.`
          : `No .purpose is above ${n === 1 ? 'it' : 'them'}. Add one, with a component for each file that matters.`),
      role: 'builder',
      ...(group.ledger ? { file: dir === '.' ? '.purpose' : `${dir}/.purpose` } : {}),
    });
  }

  const worklistCounts: Record<string, number> = {};
  for (const item of worklistAll) worklistCounts[item.kind] = (worklistCounts[item.kind] ?? 0) + 1;
  // The two lists above are cut at their caps; the counts are not.
  if (validated.invalidTotal > 0) worklistCounts['tag-invalid'] = validated.invalidTotal;
  if (prune.total > 0) worklistCounts['prune-candidate'] = prune.total;

  const map: MapFile = {
    version: 1,
    generatedAt: (input.now ?? new Date()).toISOString(),
    owners: owned.owners,
    noLedger: owned.noLedger,
    components: owned.components,
    waysIn,
    waysInFound: waysInScan.found,
    waysInNotScanned: waysInScan.notScanned,
    checks: { byObligation: validated.byObligation, behind: validated.behind, byFile, invalid: validated.invalid, believed: [...believed].sort() },
    worklist: worklistAll.slice(0, MAP_WORKLIST_CAP),
    prune,
    stats: {
      files: sourceFiles.length,
      ms: 0,
      owners: ownerCounts,
      components: componentCounts,
      waysIn: {
        derived: waysInScan.found.length,
        byKind: waysInScan.byKind,
        recorded: recordedCount,
        symbolsRecorded,
        ...flowStats,
      },
      situations: situationStats,
      obligations: { total: obligationTotal, verifies, preserves, noneTagged: obligationTotal - verifies - preserves },
      tags: {
        testFiles: testFiles.length,
        taggedFiles: Object.keys(byFile).length,
        valid: validated.valid,
        invalid: validated.invalidTotal,
        keeps,
        skippedFiles: scan.skipped.length,
      },
      handlerOnly,
      worklist: worklistCounts,
    },
  };
  map.stats.ms = Date.now() - started;
  return { map, waysInScan };
}

// ── Persistence ──────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/** A root-relative path as the map may hold it: no drive, not absolute, no `..` or empty segment. */
function isInsidePath(rel: string): boolean {
  if (!rel || rel.length > 1000 || rel.startsWith('/') || rel.includes('\\') || /^[A-Za-z]:/.test(rel)) return false;
  return !rel.split('/').some((seg) => seg === '..' || seg === '');
}

function isCountRecord(v: unknown, keys: readonly string[]): boolean {
  return isRecord(v) && keys.every((k) => typeof v[k] === 'number' && Number.isFinite(v[k] as number));
}

const PRUNE_REASONS: readonly string[] = ['untagged', 'duplicate', 'already-verified', 'all-skipped', 'no-tests'];

function isPruneResult(v: unknown): v is PruneResult {
  if (!isRecord(v) || !Array.isArray(v.candidates) || typeof v.total !== 'number' || typeof v.untagged !== 'number' || typeof v.signalsNotScanned !== 'number') return false;
  for (const c of v.candidates) {
    if (!isRecord(c) || typeof c.file !== 'string' || !isInsidePath(c.file) || typeof c.reason !== 'string' || !PRUNE_REASONS.includes(c.reason)) return false;
    if (typeof c.signal !== 'boolean' || typeof c.why !== 'string' || !isStringArray(c.lost)) return false;
    if (c.twins !== undefined && (!isStringArray(c.twins) || !c.twins.every(isInsidePath))) return false;
    if (c.symbols !== undefined && !isStringArray(c.symbols)) return false;
  }
  if (!isCountRecord(v.byReason, PRUNE_REASONS)) return false;
  if (!isCountRecord(v.held, ['named', 'onlyCheck', 'noImports', 'importsNotKnown', 'helper', 'partlyTagged'])) return false;
  return isStringArray(v.taggedButSkipped) && v.taggedButSkipped.every(isInsidePath) && isStringArray(v.only) && v.only.every(isInsidePath);
}

/**
 * True when `parsed` has the MapFile shape its readers rely on. The file is
 * generated and gitignored, but a checked-in or hand-edited copy must not
 * throw in a reader, put a non-string in an answer, or name a path outside
 * the root.
 */
export function isMapFile(parsed: unknown): parsed is MapFile {
  if (!isRecord(parsed) || parsed.version !== 1 || typeof parsed.generatedAt !== 'string') return false;
  if (!isRecord(parsed.owners)) return false;
  for (const [file, owner] of Object.entries(parsed.owners)) {
    if (!isInsidePath(file) || !isRecord(owner) || typeof owner.symbol !== 'string') return false;
    if (owner.how !== 'explicit' && owner.how !== 'derived-name' && owner.how !== 'folder') return false;
    if (owner.also !== undefined && !isStringArray(owner.also)) return false;
  }
  if (!isStringArray(parsed.noLedger) || !parsed.noLedger.every(isInsidePath)) return false;
  if (!isRecord(parsed.components)) return false;
  for (const state of Object.values(parsed.components)) {
    if (state !== 'explicit' && state !== 'derived-name' && state !== 'folder' && state !== 'none') return false;
  }
  if (!isRecord(parsed.waysIn)) return false;
  for (const w of Object.values(parsed.waysIn)) {
    if (!isRecord(w) || !isStringArray(w.derived) || !isStringArray(w.recorded)) return false;
    if (w.derivedMore !== undefined && typeof w.derivedMore !== 'number') return false;
  }
  if (!Array.isArray(parsed.waysInFound) || !isStringArray(parsed.waysInNotScanned)) return false;
  for (const w of parsed.waysInFound) {
    if (!isRecord(w) || typeof w.id !== 'string' || typeof w.kind !== 'string' || typeof w.file !== 'string' || !isInsidePath(w.file)) return false;
    if (w.line !== undefined && typeof w.line !== 'number') return false;
    if (w.gates !== undefined && !isStringArray(w.gates)) return false;
    if (w.handler !== undefined && (typeof w.handler !== 'string' || !isInsidePath(w.handler))) return false;
  }
  const checks = parsed.checks;
  if (!isRecord(checks) || !isRecord(checks.byObligation) || !isRecord(checks.behind) || !isRecord(checks.byFile) || !Array.isArray(checks.invalid)) return false;
  for (const files of [...Object.values(checks.byObligation), ...Object.values(checks.behind)]) {
    if (!isStringArray(files) || !files.every(isInsidePath)) return false;
  }
  for (const [file, entry] of Object.entries(checks.byFile)) {
    if (!isInsidePath(file) || !isRecord(entry) || !isStringArray(entry.covers)) return false;
    if (entry.keeps !== undefined && typeof entry.keeps !== 'string') return false;
    if (entry.granularity !== 'test' && entry.granularity !== 'file') return false;
    if (entry.role !== 'verifies' && entry.role !== 'preserves' && entry.role !== 'keeps') return false;
    if (entry.tests !== undefined && (!isRecord(entry.tests) || !Object.values(entry.tests).every(isStringArray))) return false;
    if (entry.behind !== undefined && !isStringArray(entry.behind)) return false;
    if (entry.seen !== undefined && (!isRecord(entry.seen) || !Object.values(entry.seen).every((v) => typeof v === 'string'))) return false;
  }
  for (const tag of checks.invalid) {
    if (!isRecord(tag) || typeof tag.file !== 'string' || !isInsidePath(tag.file)) return false;
    if (typeof tag.line !== 'number' || typeof tag.issue !== 'string' || typeof tag.text !== 'string') return false;
    if (tag.hint !== undefined && typeof tag.hint !== 'string') return false;
  }
  if (!Array.isArray(parsed.worklist)) return false;
  for (const item of parsed.worklist) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.kind !== 'string' || typeof item.target !== 'string' || typeof item.why !== 'string') return false;
    if (item.role !== undefined && typeof item.role !== 'string') return false;
    if (item.file !== undefined && (typeof item.file !== 'string' || !isInsidePath(item.file))) return false;
  }
  if (parsed.prune !== undefined && !isPruneResult(parsed.prune)) return false;
  const stats = parsed.stats;
  if (!isRecord(stats) || typeof stats.files !== 'number' || typeof stats.ms !== 'number') return false;
  if (!isCountRecord(stats.owners, ['explicit', 'derivedName', 'folder', 'none'])) return false;
  if (!isCountRecord(stats.components, ['total', 'explicit', 'derivedName', 'folder', 'none'])) return false;
  if (!isCountRecord(stats.waysIn, ['derived', 'recorded', 'symbolsRecorded', 'flows', 'flowsNoneRecorded', 'flowsNoneDerived'])) return false;
  if (!isCountRecord((stats.waysIn as Record<string, unknown>).byKind, ['http', 'cli', 'mcp', 'hook'])) return false;
  if (!isCountRecord(stats.situations, ['total', 'confirmed', 'realCase', 'assumed', 'ignored', 'flows', 'flowsWithNone'])) return false;
  if (!isCountRecord(stats.obligations, ['total', 'verifies', 'preserves', 'noneTagged'])) return false;
  if (!isCountRecord(stats.tags, ['testFiles', 'taggedFiles', 'valid', 'invalid', 'keeps', 'skippedFiles'])) return false;
  if (typeof stats.handlerOnly !== 'number' || !isRecord(stats.worklist) || !Object.values(stats.worklist).every((v) => typeof v === 'number')) return false;
  return true;
}

/** Read a persisted map. Null when it is absent, unreadable, another version or not the expected shape. */
export function readMapFile(rootDir: string, file: string = path.join(rootDir, MAP_FILE)): MapFile | null {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile()) return null;
    const parsed: unknown = JSON.parse(readProjectText(file, projectOf(file, rootDir), { maxBytes: GENERATED_FILE_MAX_BYTES }));
    return isMapFile(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Write a map (temp file then rename, so a reader never sees half a file). */
export function writeMapFile(rootDir: string, data: MapFile, file: string = path.join(rootDir, MAP_FILE)): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}
