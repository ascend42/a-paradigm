/**
 * #assessment: the mechanical assessment of a project's Paradigm layer, as
 * data (Paradigm 9.0, spec R3 b). No model is called and nothing is written.
 *
 * buildAssessment(root, scope) counts what the code derived and nothing else:
 * every number is a length of a list this module or the work map built. What
 * was not scanned is named in `notLookedAt`; nothing is estimated.
 *
 * One implementation: ownership, ways in, tags, the worklist kinds and the
 * prune candidates are the work map's (#work-map, #prune-candidates);
 * obligations are symbolObligations, the rule obligationsFor counts
 * (#obligations); description size, declared paths and edges are
 * ledgerReport's rows (#ledger-report); a `checks` command is read by
 * parseCheckCommand (#check-commands). The hook rows are handed in by the
 * caller, because the CLI derives them and paradigm-mcp does not import the
 * CLI.
 *
 * A scope word chooses the sections; a path or a symbol narrows every count
 * to that area (the files under the path or owned by the symbol and what it
 * names one hop away, the symbols declared or owning there, and the test
 * files beside them or tagged to them). Project-wide rows (hooks, CI, the
 * ledger rows) are left out of a narrowed assessment and listed as not
 * looked at.
 *
 * Wording: a count never says a thing is done. A tagged check CLAIMS an
 * obligation; a prune candidate is a file for a person to judge.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  aggregateFromDirectory,
  buildSymbolIndex,
  isMapSourceFile,
  parseCheckCommand,
  resolveSymbol,
  symbolObligations,
  type AggregationResult,
  type ImportEdgeFile,
  type InvalidCheckTag,
  type MapFile,
  type PruneCandidate,
  type PruneHeld,
  type PruneReason,
  type SymbolEntry,
} from '@a-company/premise-core';
import { ruledSituations } from './situation-rulings.js';
import { isBelievedSource, readSituations, readTrapsAndChecks, type ExpectationSource } from '@a-company/purpose-core';
import { ledgerReport, type LedgerReportRow } from './ledger-report.js';
import { obligationsFor } from './obligations.js';
import { listProjectFiles } from './project-files.js';
import { isFixturePath, isTestPath } from './test-path.js';
import { computeWorkMap, loadWorkMap } from './work-map-store.js';
import { loadImportEdges } from './import-edges-store.js';

export type AssessmentScope =
  | { kind: 'project' | 'ledger' | 'tests' | 'docs' | 'agents' }
  | { kind: 'path'; path: string }
  | { kind: 'symbol'; symbol: string };

export type AssessmentSection = 'ownership' | 'waysIn' | 'obligations' | 'flows' | 'situations' | 'tags' | 'prune' | 'cannotFire' | 'hooks' | 'ci' | 'ledger' | 'untagged';

/** Which sections a scope word reports. A path or a symbol reports all but the project-wide rows. */
export const SCOPE_SECTIONS: Readonly<Record<AssessmentScope['kind'], readonly AssessmentSection[]>> = Object.freeze({
  project: ['ownership', 'waysIn', 'obligations', 'flows', 'situations', 'tags', 'prune', 'cannotFire', 'hooks', 'ci', 'ledger', 'untagged'],
  ledger: ['ownership', 'waysIn', 'flows', 'situations', 'cannotFire', 'ledger'],
  tests: ['waysIn', 'obligations', 'situations', 'tags', 'prune', 'cannotFire', 'hooks', 'ci', 'untagged'],
  docs: [],
  agents: [],
  path: ['ownership', 'waysIn', 'obligations', 'flows', 'situations', 'tags', 'prune', 'cannotFire'],
  symbol: ['ownership', 'waysIn', 'obligations', 'flows', 'situations', 'tags', 'prune', 'cannotFire'],
});

/** A hook row as `paradigm doctor` words it. */
export interface AssessmentHookRow {
  name: string;
  status: string;
  message: string;
}

export interface AssessmentGiven {
  aggregation?: AggregationResult;
  files?: readonly string[];
  /** A map the caller already has. Otherwise `.paradigm/map.json` is read, and the map is built in memory when it is absent, predates the prune list, or a file it is built from is newer than it. */
  map?: MapFile;
  /** Hook state as the CLI's doctor derives it. Absent: listed under not looked at. */
  hooks?: { rows: AssessmentHookRow[] };
  /** Files changed against a base ref, for the untagged list. Absent: listed under not looked at. */
  changed?: { base: string; files: readonly string[] } | { base: string; error: string };
  now?: Date;
}

export interface CheckState {
  total: number;
  /** A tagged check goes through the real entry. */
  real: number;
  /** Tagged checks call the handler behind it only. */
  behind: number;
  none: number;
}

export interface ObligationKindCounts {
  symbols: number;
  total: number;
  verifies: number;
  preserves: number;
  /** Of `preserves`: reached only behind the way in. */
  handlerOnly: number;
  noneTagged: number;
}

export interface CannotFireItem {
  symbol: string;
  command: string;
  /** What the command names that is not there. */
  missing: string[];
  purposeFile: string;
}

export interface UntaggedSymbol {
  symbol: string;
  /** The changed files it owns. */
  files: string[];
  obligations: number;
  /** Obligation keys with no tagged check. */
  noneTagged: string[];
  /** Test files beside the owning files (same folder or its `tests` / `__tests__`, same stem) or that import them. */
  testsBeside: string[];
}

export interface UntaggedList {
  /** What the list was taken from: `main` (a git ref), or the symbol or path asked for. */
  from: string;
  changedFiles: number;
  /** Changed source files (tests left out) no component owns: no obligation can be derived for them. */
  unowned: string[];
  symbols: UntaggedSymbol[];
  totals: { symbols: number; obligations: number; noneTagged: number; tagged: number };
}

export interface AssessmentGap {
  id: string;
  /** How many. */
  count: number;
  /** Out of how many. */
  of: number;
  /** One plain line. */
  line: string;
  /** The agent role whose work it is. */
  role: string;
  /** Where to start. */
  first?: string;
}

export interface Assessment {
  version: 1;
  generatedAt: string;
  scope: { kind: AssessmentScope['kind']; value?: string; label: string };
  sections: AssessmentSection[];
  /** `memory`: the map was built now; `newerFiles` is set when that is because the saved map is older than files it is built from. */
  map: { source: 'map.json' | 'memory'; generatedAt: string; newerFiles?: number };
  /** A path or symbol scope: what the area holds. */
  area?: { files: number; symbols: string[]; symbolsTotal: number; testFiles: number };
  ownership?: {
    components: { total: number; explicit: number; derivedName: number; folder: number; none: number };
    files: { total: number; explicit: number; derivedName: number; folder: number; noLedger: number };
    /** Source files no component owns, by folder, largest first. `ledger` is false when no .purpose is above them. */
    unownedByFolder: Array<{ folder: string; files: number; ledger: boolean }>;
    /** Components the ledger reaches by folder only or not at all. At most ASSESSMENT_LIST_CAP; the counts above are whole. */
    componentsOwningNoFile: string[];
  };
  waysIn?: {
    derived: number;
    recorded: number;
    byKind: Record<string, CheckState>;
    checks: CheckState;
    flows: { total: number; noneRecorded: number };
    /** Routes listed with no gate, and gate checks in code that no gate symbol names. */
    refusalsNoGate: number;
    notScanned: string[];
  };
  obligations?: {
    total: number;
    verifies: number;
    preserves: number;
    handlerOnly: number;
    noneTagged: number;
    byKind: Record<'component' | 'flow' | 'gate' | 'signal', ObligationKindCounts>;
    gates: { total: number; bothCases: number };
    /** A narrowed scope only: the keys with no tagged check, at most ASSESSMENT_LIST_CAP. */
    noneTaggedKeys?: string[];
  };
  flows?: { total: number; withSituation: number; withoutSituation: string[] };
  situations?: {
    total: number;
    confirmed: number;
    realCase: number;
    assumed: number;
    /** Values a reader skipped or read down. */
    ignored: number;
    /** Written `confirmed` or `real-case` with no person's ruling behind them (#situation-rulings): counted in `assumed`. */
    claimed?: number;
    list: Array<{ target: string; source: ExpectationSource }>;
  };
  tags?: {
    testFiles: number;
    taggedFiles: number;
    /** Files by what their tags do. */
    verifies: number;
    preserves: number;
    keepsOnly: number;
    untaggedFiles: number;
    valid: number;
    invalid: number;
    invalidList: InvalidCheckTag[];
  };
  prune?: {
    total: number;
    byReason: Record<PruneReason, number>;
    candidates: PruneCandidate[];
    /** Whole-project counts of untagged files left off the list. Absent in a narrowed scope. */
    held?: PruneHeld;
    taggedButSkipped: string[];
    only: string[];
    signalsNotScanned: number;
  };
  cannotFire?: {
    /** `checks` commands read. */
    commands: number;
    /** Commands that name no file, folder or package script this module can look up: not judged. */
    notJudged: number;
    items: CannotFireItem[];
    /** `tests` / `test` values in a .purpose that name a missing file (the ledger report's count). */
    testPathsMissing: number;
  };
  hooks?: { rows: AssessmentHookRow[] };
  ci?: { testsOnPullRequests: 'yes' | 'no' | 'not determined'; workflows: number; evidence: string };
  ledger?: { rows: LedgerReportRow[]; descriptionsOver: number; pathsMissing: number; unparsedPurposeFiles: number };
  untagged?: UntaggedList;
  /** Every gap with a count above zero, largest first. */
  gaps: AssessmentGap[];
  /** Derived worklist items by kind (the map's; `paradigm migrate --worklist` lists them). Whole project. */
  worklist: Record<string, number>;
  notLookedAt: string[];
}

export const ASSESSMENT_LIST_CAP = 50;

const fmt = (n: number): string => n.toLocaleString('en-US');
const zeroState = (): CheckState => ({ total: 0, real: 0, behind: 0, none: 0 });
const zeroKind = (): ObligationKindCounts => ({ symbols: 0, total: 0, verifies: 0, preserves: 0, handlerOnly: 0, noneTagged: 0 });

function under(file: string, dir: string): boolean {
  return dir === '' || dir === '.' || file === dir || file.startsWith(`${dir}/`);
}

/** A scope path as given, made root-relative with forward slashes; null when it leaves the root. */
export function normalizeScopePath(rootDir: string, given: string): string | null {
  if (typeof given !== 'string' || given.length === 0 || given.length > 1000 || /[\u0000-\u001f\u007f]/.test(given)) return null;
  const root = path.resolve(rootDir);
  const rel = path.relative(root, path.resolve(root, given)).split(path.sep).join('/');
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel === '' ? '.' : rel.replace(/\/+$/, '');
}

function stemOf(file: string): string {
  const base = file.slice(file.lastIndexOf('/') + 1);
  return base.replace(/\.[^.]+$/, '').replace(/[._-](?:test|spec)$/i, '');
}

/** Test files beside a source file: same folder or its `tests` / `__tests__` / `test`, same stem. */
function besideTests(file: string, testsByDir: ReadonlyMap<string, string[]>): string[] {
  const slash = file.lastIndexOf('/');
  const dir = slash === -1 ? '' : file.slice(0, slash);
  const stem = stemOf(file);
  const out: string[] = [];
  for (const d of [dir, `${dir ? `${dir}/` : ''}__tests__`, `${dir ? `${dir}/` : ''}tests`, `${dir ? `${dir}/` : ''}test`]) {
    for (const t of testsByDir.get(d) ?? []) if (stemOf(t) === stem) out.push(t);
  }
  return out;
}

interface Shared {
  root: string;
  aggregation: AggregationResult;
  files: readonly string[];
  map: MapFile;
  testFiles: string[];
  testsByDir: Map<string, string[]>;
  /** Source file to the test files that import it; null when there is no import scan. */
  testImporters: Map<string, string[]> | null;
  declared: SymbolEntry[];
}

function shared(root: string, aggregation: AggregationResult, files: readonly string[], map: MapFile, scan: ImportEdgeFile | null): Shared {
  const testFiles = files.filter((f) => !isFixturePath(f) && isTestPath(f));
  const testsByDir = new Map<string, string[]>();
  for (const t of testFiles) {
    const slash = t.lastIndexOf('/');
    const dir = slash === -1 ? '' : t.slice(0, slash);
    const list = testsByDir.get(dir);
    if (list) list.push(t);
    else testsByDir.set(dir, [t]);
  }
  let testImporters: Map<string, string[]> | null = null;
  if (scan) {
    testImporters = new Map();
    for (const t of testFiles) {
      for (const f of scan.files[t]?.imports ?? []) {
        const list = testImporters.get(f);
        if (list) list.push(t);
        else testImporters.set(f, [t]);
      }
    }
  }
  return { root, aggregation, files, map, testFiles, testsByDir, testImporters, declared: aggregation.symbols.filter((s) => s.declared !== false) };
}

/** The source files a component owns in the map, explicit or by name. */
function filesOwnedBy(map: MapFile): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [file, owner] of Object.entries(map.owners)) {
    if (owner.how === 'folder') continue;
    for (const symbol of [owner.symbol, ...(owner.also ?? [])]) {
      const list = out.get(symbol);
      if (list) list.push(file);
      else out.set(symbol, [file]);
    }
  }
  return out;
}

function testsNear(s: Shared, files: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    for (const t of besideTests(f, s.testsByDir)) out.add(t);
    for (const t of s.testImporters?.get(f) ?? []) out.add(t);
  }
  return [...out].sort();
}

/**
 * The tagging list (slice 3.7): for each component that owns one of `files`,
 * its obligations with no tagged check and the test files beside what it
 * owns. `files` are root-relative; test files and fixtures are left out.
 */
export function untaggedFor(
  ctx: { rootDir: string; aggregation: AggregationResult; files?: readonly string[]; scan?: ImportEdgeFile | null },
  map: MapFile,
  target: { from: string; files: readonly string[] } | { from: string; symbols: readonly string[] },
): UntaggedList {
  const root = path.resolve(ctx.rootDir);
  // The persisted import scan, or one taken in memory: nothing is written either way.
  const scan = ctx.scan !== undefined ? ctx.scan : loadImportEdges(root, { build: 'memory' });
  return untaggedFrom(shared(root, ctx.aggregation, ctx.files ?? listProjectFiles(root).files, map, scan), target);
}

function untaggedFrom(s: Shared, target: { from: string; files: readonly string[] } | { from: string; symbols: readonly string[] }): UntaggedList {
  const map = s.map;
  const owned = filesOwnedBy(map);
  const bySymbol = new Map<string, string[]>();
  const unowned: string[] = [];
  let changedFiles = 0;
  if ('files' in target) {
    changedFiles = target.files.length;
    for (const file of [...new Set(target.files)].sort()) {
      if (isTestPath(file) || isFixturePath(file)) continue;
      const owner = map.owners[file];
      if (!owner || owner.how === 'folder') {
        // Only a file the map counts as source can be owned; a doc or a config file is not unowned.
        if (owner || map.noLedger.includes(file)) unowned.push(file);
        continue;
      }
      for (const symbol of [owner.symbol, ...(owner.also ?? [])]) {
        const list = bySymbol.get(symbol);
        if (list) list.push(file);
        else bySymbol.set(symbol, [file]);
      }
    }
  } else {
    for (const symbol of target.symbols) bySymbol.set(symbol, owned.get(symbol) ?? []);
  }
  const entries = new Map(s.declared.map((e) => [e.symbol, e]));
  const symbols: UntaggedSymbol[] = [];
  const totals = { symbols: 0, obligations: 0, noneTagged: 0, tagged: 0 };
  for (const symbol of [...bySymbol.keys()].sort()) {
    const entry = entries.get(symbol);
    if (!entry) continue;
    const specs = symbolObligations(entry, map.waysIn[symbol]);
    const noneTagged = specs.filter((o) => !map.checks.byObligation[o.key] && !map.checks.behind[o.key]).map((o) => o.key);
    totals.symbols++;
    totals.obligations += specs.length;
    totals.noneTagged += noneTagged.length;
    totals.tagged += specs.length - noneTagged.length;
    symbols.push({ symbol, files: bySymbol.get(symbol) ?? [], obligations: specs.length, noneTagged, testsBeside: testsNear(s, owned.get(symbol) ?? []) });
  }
  return { from: target.from, changedFiles, unowned, symbols, totals };
}

/** The untagged list as text, one block per symbol. */
export function formatUntaggedList(list: UntaggedList): string[] {
  const t = list.totals;
  const lines = [
    `Untagged, from ${list.from}: ${fmt(t.symbols)} symbol${t.symbols === 1 ? '' : 's'}, ${fmt(t.obligations)} obligations, ${fmt(t.noneTagged)} with no tagged check, ${fmt(t.tagged)} tagged`,
  ];
  for (const sym of list.symbols) {
    lines.push('');
    lines.push(`${sym.symbol}  ${sym.noneTagged.length} of ${sym.obligations} with no tagged check`);
    for (const key of sym.noneTagged.slice(0, 12)) lines.push(`  none-tagged  ${key}`);
    if (sym.noneTagged.length > 12) lines.push(`  (+${sym.noneTagged.length - 12} more)`);
    for (const f of sym.files.slice(0, 6)) lines.push(`  owns         ${f}`);
    if (sym.files.length > 6) lines.push(`  (+${sym.files.length - 6} more files)`);
    if (sym.testsBeside.length === 0) lines.push('  tests beside none found');
    for (const f of sym.testsBeside.slice(0, 8)) lines.push(`  test beside  ${f}`);
    if (sym.testsBeside.length > 8) lines.push(`  (+${sym.testsBeside.length - 8} more tests)`);
  }
  if (list.unowned.length > 0) {
    lines.push('');
    lines.push(`${fmt(list.unowned.length)} changed source file${list.unowned.length === 1 ? '' : 's'} no component owns (no obligation can be derived):`);
    for (const f of list.unowned.slice(0, 20)) lines.push(`  ${f}`);
    if (list.unowned.length > 20) lines.push(`  (+${list.unowned.length - 20} more)`);
  }
  return lines;
}

// ── Checks that cannot fire ──────────────────────────────────────────────────

function cannotFire(s: Shared, entries: readonly SymbolEntry[], testPathsMissing: number): NonNullable<Assessment['cannotFire']> {
  const out: NonNullable<Assessment['cannotFire']> = { commands: 0, notJudged: 0, items: [], testPathsMissing };
  const scripts = new Map<string, Set<string> | null>();
  const scriptsOf = (dir: string): Set<string> | null => {
    let set = scripts.get(dir);
    if (set !== undefined) return set;
    set = null;
    try {
      const file = path.join(s.root, dir, 'package.json');
      if (fs.lstatSync(file).isFile()) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { scripts?: unknown };
        set = new Set(parsed.scripts && typeof parsed.scripts === 'object' ? Object.keys(parsed.scripts) : []);
      }
    } catch {
      set = null;
    }
    scripts.set(dir, set);
    return set;
  };
  const exists = (rel: string): boolean => {
    try {
      fs.lstatSync(path.join(s.root, rel));
      return true;
    } catch {
      return false;
    }
  };
  /** What one reading of the command names that is not there; null when it names nothing to look up. */
  const missingFrom = (command: string, start: string): string[] | null => {
    const parsed = parseCheckCommand(command, start);
    if (!parsed.read || parsed.dirs.length + parsed.files.length + parsed.scripts.length === 0) return null;
    const missing: string[] = [];
    for (const dir of parsed.dirs) if (dir && !exists(dir)) missing.push(`folder ${dir}`);
    for (const file of parsed.files) if (!exists(file)) missing.push(`file ${file}`);
    for (const script of parsed.scripts) {
      const set = scriptsOf(script.dir);
      if (!set) missing.push(`package.json in ${script.dir || 'the root'}`);
      else if (!set.has(script.name)) missing.push(`package script ${script.name} in ${script.dir || 'the root'}`);
    }
    return missing;
  };
  for (const entry of entries) {
    const checks = readTrapsAndChecks(entry.data).checks;
    if (checks.length === 0) continue;
    const purposeFile = path.relative(s.root, entry.filePath).split(path.sep).join('/');
    const purposeDir = path.posix.dirname(purposeFile);
    for (const command of checks) {
      out.commands++;
      // A command is written from the root or from its .purpose folder: it cannot fire only when neither reading holds.
      const fromRoot = missingFrom(command, '');
      const fromDir = purposeDir === '.' || purposeFile.startsWith('..') ? fromRoot : missingFrom(command, purposeDir);
      if (fromRoot === null) {
        out.notJudged++;
        continue;
      }
      if (fromRoot.length === 0 || (fromDir !== null && fromDir.length === 0)) continue;
      out.items.push({ symbol: entry.symbol, command: command.length > 200 ? `${command.slice(0, 199)}…` : command, missing: fromRoot, purposeFile });
    }
  }
  return out;
}

// ── CI ───────────────────────────────────────────────────────────────────────

const TEST_COMMAND_RE = /\b(?:npm (?:run )?test|pnpm (?:run )?test|yarn (?:run )?test|bun (?:run )?test|vitest|jest|pytest|go test|cargo test|mvn (?:-\S+ )*test|gradle\w* test|dotnet test|swift test|phpunit|rspec)\b/;
const WORKFLOW_MAX_BYTES = 256 * 1024;

/**
 * Whether any CI workflow runs a test command on pull requests, read from the
 * text of `.github/workflows/*.yml`. `yes`: one workflow names `pull_request`
 * and a test command. `no`: there is no workflow, or none names
 * `pull_request`. `not determined`: a workflow runs on pull requests and no
 * test command is seen in it (a script may run the tests). Other CI systems
 * are not read.
 */
export function ciState(rootDir: string, files: readonly string[]): NonNullable<Assessment['ci']> {
  const workflows = files.filter((f) => f.startsWith('.github/workflows/') && /\.ya?ml$/.test(f));
  if (workflows.length === 0) return { testsOnPullRequests: 'no', workflows: 0, evidence: 'no file under .github/workflows' };
  const onPull: string[] = [];
  for (const rel of workflows.sort()) {
    let text: string;
    try {
      const abs = path.join(rootDir, rel);
      const st = fs.lstatSync(abs);
      if (!st.isFile() || st.size > WORKFLOW_MAX_BYTES) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    if (!/\bpull_request(?:_target)?\b/.test(text)) continue;
    onPull.push(rel);
    if (TEST_COMMAND_RE.test(text)) return { testsOnPullRequests: 'yes', workflows: workflows.length, evidence: `${rel} names pull_request and a test command` };
  }
  if (onPull.length === 0) return { testsOnPullRequests: 'no', workflows: workflows.length, evidence: 'no workflow names pull_request' };
  return { testsOnPullRequests: 'not determined', workflows: workflows.length, evidence: `${onPull[0]} runs on pull requests and names no test command this scan knows` };
}

// ── The assessment ───────────────────────────────────────────────────────────

/** A scope in a few words: `project`, `tests`, `packages/x`, `#component`. */
export function scopeLabel(scope: AssessmentScope): string {
  return scope.kind === 'path' ? scope.path : scope.kind === 'symbol' ? scope.symbol : scope.kind;
}

/**
 * How many of the files the map is built from (source, test and `.purpose`
 * files) were modified after the map was built. Stats only: no content is read.
 * A file deleted since the list was taken is not counted.
 */
function newerThanMap(root: string, files: readonly string[], builtAt: string): number {
  const built = Date.parse(builtAt);
  let newer = 0;
  for (const rel of files) {
    const isPurpose = rel === '.purpose' || rel.endsWith('/.purpose');
    if (!isPurpose && !isMapSourceFile(rel) && !isTestPath(rel)) continue;
    try {
      if (fs.statSync(path.join(root, rel)).mtimeMs > built) newer++;
    } catch {
      // deleted since the file list was taken
    }
  }
  return newer;
}

/**
 * True when the persisted map names a file the project no longer has: a test
 * deleted since the map was built (its invalid tag would still be reported),
 * or a source file removed. Such a map is stale: the assessment builds one in memory.
 */
function mapNamesMissingFile(map: MapFile, present: ReadonlySet<string>): boolean {
  const named = [
    ...Object.keys(map.owners),
    ...map.noLedger,
    ...Object.keys(map.checks.byFile),
    ...map.checks.invalid.map((i) => i.file),
    ...(map.prune?.candidates ?? []).map((c) => c.file),
  ];
  return named.some((f) => !present.has(f));
}

/**
 * Build the mechanical assessment. Reads the project; writes nothing. A scope
 * that names a path outside the root or a symbol that is not declared throws
 * an Error whose message is one plain line.
 */
export async function buildAssessment(rootDir: string, scope: AssessmentScope = { kind: 'project' }, given: AssessmentGiven = {}): Promise<Assessment> {
  const root = path.resolve(rootDir);
  const aggregation = given.aggregation ?? (await aggregateFromDirectory(root));
  const files = given.files ?? listProjectFiles(root).files;
  const src = { rootDir: root, aggregation };

  // One import scan for the whole assessment: the persisted one, or one taken in memory.
  const scan = loadImportEdges(root, { build: 'memory' });
  let mapSource: 'map.json' | 'memory' = 'memory';
  let newerFiles: number | undefined;
  let map = given.map;
  if (!map) {
    const persisted = loadWorkMap(src, { build: false });
    // A map that names a file no longer present is stale whatever its age: it is not used.
    if (persisted?.prune && !mapNamesMissingFile(persisted, new Set(files))) {
      const newer = newerThanMap(root, files, persisted.generatedAt);
      if (newer === 0) {
        map = persisted;
        mapSource = 'map.json';
      } else {
        newerFiles = newer;
      }
    }
    map ??= computeWorkMap(src, files, { scan });
  }
  const s = shared(root, aggregation, files, map, scan);
  const sections = [...SCOPE_SECTIONS[scope.kind]];
  const has = (section: AssessmentSection): boolean => sections.includes(section);
  const notLookedAt: string[] = [];
  const narrowed = scope.kind === 'path' || scope.kind === 'symbol';

  // ── The area a path or a symbol names ──
  const owned = filesOwnedBy(map);
  let fileIn: (file: string) => boolean = () => true;
  let symbolIn: (entry: SymbolEntry) => boolean = () => true;
  let testIn: (file: string) => boolean = () => true;
  let area: Assessment['area'];
  let value: string | undefined;
  if (scope.kind === 'path') {
    const dir = normalizeScopePath(root, scope.path);
    if (dir === null) throw new Error(`${String(scope.path).slice(0, 120)} is outside this project.`);
    if (!files.some((f) => under(f, dir))) throw new Error(`No project file is under ${dir}.`);
    value = dir;
    fileIn = (file) => under(file, dir);
    const symbols = new Set<string>();
    for (const entry of s.declared) {
      // Declared in a .purpose under the path, or owning a file under it.
      const rel = path.relative(root, entry.filePath).split(path.sep).join('/');
      const declaredHere = entry.source === 'purpose' && !rel.startsWith('..') && under(rel, dir);
      if (declaredHere || (owned.get(entry.symbol) ?? []).some((f) => under(f, dir))) symbols.add(entry.symbol);
    }
    symbolIn = (entry) => symbols.has(entry.symbol);
    const near = new Set(testsNear(s, Object.keys(map.owners).filter((f) => under(f, dir))));
    testIn = (file) => under(file, dir) || near.has(file);
    area = { files: 0, symbols: [...symbols].sort().slice(0, ASSESSMENT_LIST_CAP), symbolsTotal: symbols.size, testFiles: 0 };
  } else if (scope.kind === 'symbol') {
    const index = buildSymbolIndex(aggregation);
    const asked = resolveSymbol(index, scope.symbol).entry;
    if (!asked || asked.declared === false) throw new Error(`${String(scope.symbol).slice(0, 120)} is not a declared symbol here.`);
    // The symbol and what it names one hop away: the same reach as an obligation list.
    const list = obligationsFor({ rootDir: root, index, aggregation }, { symbol: asked.symbol }, { map, cap: 1 });
    value = asked.symbol;
    const symbols = new Set(list.symbols);
    const mine = new Set<string>();
    for (const symbol of symbols) for (const f of owned.get(symbol) ?? []) mine.add(f);
    fileIn = (file) => mine.has(file);
    symbolIn = (entry) => symbols.has(entry.symbol);
    const near = new Set(testsNear(s, [...mine]));
    for (const [file, entry] of Object.entries(map.checks.byFile)) {
      if (entry.covers.some((key) => [...symbols].some((sym) => key.startsWith(`${sym}:`)))) near.add(file);
    }
    testIn = (file) => near.has(file);
    area = { files: 0, symbols: [...symbols].slice(0, ASSESSMENT_LIST_CAP), symbolsTotal: symbols.size, testFiles: 0 };
  }
  const entries = s.declared.filter(symbolIn);
  const testFiles = s.testFiles.filter(testIn);
  if (area) {
    area.files = Object.keys(map.owners).filter(fileIn).length + map.noLedger.filter(fileIn).length;
    area.testFiles = testFiles.length;
  }

  const out: Assessment = {
    version: 1,
    generatedAt: (given.now ?? new Date()).toISOString(),
    scope: { kind: scope.kind, ...(value ? { value } : {}), label: value ?? scope.kind },
    sections,
    map: { source: mapSource, generatedAt: map.generatedAt, ...(newerFiles !== undefined ? { newerFiles } : {}) },
    ...(area ? { area } : {}),
    gaps: [],
    worklist: map.stats.worklist,
    notLookedAt,
  };
  const gaps: AssessmentGap[] = [];
  const gap = (g: AssessmentGap): void => {
    if (g.count > 0) gaps.push(g);
  };

  // ── Ownership ──
  if (has('ownership')) {
    const components = { total: 0, explicit: 0, derivedName: 0, folder: 0, none: 0 };
    const owningNoFile: string[] = [];
    const inScope = new Set(entries.map((e) => e.symbol));
    for (const symbol of Object.keys(map.components).sort()) {
      if (!inScope.has(symbol)) continue;
      const state = map.components[symbol];
      components.total++;
      if (state === 'explicit') components.explicit++;
      else if (state === 'derived-name') components.derivedName++;
      else {
        if (state === 'folder') components.folder++;
        else components.none++;
        owningNoFile.push(symbol);
      }
    }
    const fileCounts = { total: 0, explicit: 0, derivedName: 0, folder: 0, noLedger: 0 };
    const folders = new Map<string, { files: number; ledger: boolean }>();
    const count = (folder: string, ledger: boolean): void => {
      const f = folders.get(folder);
      if (f) f.files++;
      else folders.set(folder, { files: 1, ledger });
    };
    for (const [file, owner] of Object.entries(map.owners)) {
      if (!fileIn(file)) continue;
      fileCounts.total++;
      if (owner.how === 'explicit') fileCounts.explicit++;
      else if (owner.how === 'derived-name') fileCounts.derivedName++;
      else {
        fileCounts.folder++;
        count(owner.symbol.startsWith('scope:') ? owner.symbol.slice('scope:'.length) || '.' : '.', true);
      }
    }
    for (const file of map.noLedger) {
      if (!fileIn(file)) continue;
      fileCounts.total++;
      fileCounts.noLedger++;
      const slash = file.indexOf('/');
      count(slash === -1 ? '.' : file.slice(0, slash), false);
    }
    const unownedByFolder = [...folders.entries()]
      .map(([folder, f]) => ({ folder, files: f.files, ledger: f.ledger }))
      .sort((a, b) => b.files - a.files || (a.folder < b.folder ? -1 : 1));
    out.ownership = { components, files: fileCounts, unownedByFolder, componentsOwningNoFile: owningNoFile.slice(0, ASSESSMENT_LIST_CAP) };
    const unownedFiles = fileCounts.folder + fileCounts.noLedger;
    gap({
      id: 'files-no-owner',
      count: unownedFiles,
      of: fileCounts.total,
      line: `files: ${fmt(unownedFiles)} of ${fmt(fileCounts.total)} source files are owned by no component, in ${fmt(unownedByFolder.length)} folder${unownedByFolder.length === 1 ? '' : 's'}`,
      role: 'builder',
      ...(unownedByFolder[0] ? { first: `${unownedByFolder[0].folder} (${fmt(unownedByFolder[0].files)})` } : {}),
    });
    gap({
      id: 'components-no-file',
      count: owningNoFile.length,
      of: components.total,
      line: `ledger: ${fmt(owningNoFile.length)} of ${fmt(components.total)} components own no file the ledger can name`,
      role: 'builder',
      ...(owningNoFile[0] ? { first: owningNoFile[0] } : {}),
    });
  }

  // ── Obligations, and the check state of each way in ──
  const viaState = new Map<string, 'real' | 'behind' | 'none'>();
  const byKind = { component: zeroKind(), flow: zeroKind(), gate: zeroKind(), signal: zeroKind() };
  const totals = zeroKind();
  const gateCases = { total: 0, bothCases: 0 };
  const noneTaggedKeys: string[] = [];
  for (const entry of entries) {
    const specs = symbolObligations(entry, map.waysIn[entry.symbol]);
    if (specs.length === 0) continue;
    const kind = byKind[entry.type as keyof typeof byKind];
    if (!kind) continue;
    kind.symbols++;
    totals.symbols++;
    let tagged = 0;
    for (const spec of specs) {
      const real = (map.checks.byObligation[spec.key] ?? []).length > 0;
      const behind = !real && (map.checks.behind[spec.key] ?? []).length > 0;
      for (const c of [kind, totals]) {
        c.total++;
        if (real && spec.source && isBelievedSource(spec.source) && (map.checks.believed ?? []).includes(spec.key)) c.verifies++;
        else if (real || behind) {
          c.preserves++;
          if (behind) c.handlerOnly++;
        } else c.noneTagged++;
      }
      if (real || behind) tagged++;
      else if (noneTaggedKeys.length < ASSESSMENT_LIST_CAP) noneTaggedKeys.push(spec.key);
      if (spec.via) {
        const now = viaState.get(spec.via);
        if (real) viaState.set(spec.via, 'real');
        else if (behind && now !== 'real') viaState.set(spec.via, 'behind');
        else if (!now) viaState.set(spec.via, 'none');
      }
    }
    if (entry.type === 'gate') {
      gateCases.total++;
      if (tagged === specs.length) gateCases.bothCases++;
    }
  }
  if (has('obligations')) {
    out.obligations = {
      total: totals.total,
      verifies: totals.verifies,
      preserves: totals.preserves,
      handlerOnly: totals.handlerOnly,
      noneTagged: totals.noneTagged,
      byKind,
      gates: gateCases,
      ...(narrowed ? { noneTaggedKeys } : {}),
    };
    gap({
      id: 'obligations-none-tagged',
      count: totals.noneTagged,
      of: totals.total,
      line: `obligations: ${fmt(totals.noneTagged)} of ${fmt(totals.total)} have no tagged check (${fmt(totals.verifies)} verified, ${fmt(totals.preserves)} preserved)`,
      role: 'tester',
      ...(noneTaggedKeys[0] ? { first: noneTaggedKeys[0] } : {}),
    });
    gap({
      id: 'gates-one-case',
      count: gateCases.total - gateCases.bothCases,
      of: gateCases.total,
      line: `gates: ${fmt(gateCases.total - gateCases.bothCases)} of ${fmt(gateCases.total)} lack a tagged check for the allowed case, the refused case or both`,
      role: 'security',
    });
  }

  // ── Ways in ──
  if (has('waysIn')) {
    const kinds: Record<string, CheckState> = {};
    const checks = zeroState();
    let derived = 0;
    for (const w of map.waysInFound) {
      // A way in belongs where it is answered: the handler file when a line shows one
      // (a command's action, a route's router), else the file that registers it. So
      // `refactor <a command's folder>` lists that command's way in.
      if (!fileIn(w.handler ?? w.file)) continue;
      derived++;
      const k = (kinds[w.kind] ??= zeroState());
      const state = viaState.get(w.id) ?? 'none';
      for (const c of [k, checks]) {
        c.total++;
        c[state]++;
      }
    }
    let recorded = 0;
    let flowsTotal = 0;
    let noneRecorded = 0;
    for (const entry of entries) {
      const mine = map.waysIn[entry.symbol]?.recorded.length ?? 0;
      recorded += mine;
      if (entry.type === 'flow') {
        flowsTotal++;
        if (mine === 0) noneRecorded++;
      }
    }
    const inScope = new Set(entries.map((e) => e.symbol));
    const refusalsNoGate = narrowed
      ? map.worklist.filter((i) => i.kind === 'refusal-no-gate' && ((i.file !== undefined && fileIn(i.file)) || inScope.has(i.target))).length
      : map.stats.worklist['refusal-no-gate'] ?? 0;
    out.waysIn = { derived, recorded, byKind: kinds, checks, flows: { total: flowsTotal, noneRecorded }, refusalsNoGate, notScanned: map.waysInNotScanned };
    gap({
      id: 'ways-in-no-check',
      count: checks.none,
      of: checks.total,
      line: `ways in: ${fmt(checks.none)} of ${fmt(checks.total)} derived have no tagged check (${fmt(checks.real)} through the real entry, ${fmt(checks.behind)} behind the handler only)`,
      role: 'tester',
    });
    gap({ id: 'refusals-no-gate', count: refusalsNoGate, of: refusalsNoGate, line: `refusals: ${fmt(refusalsNoGate)} place${refusalsNoGate === 1 ? '' : 's'} refuse access where no gate symbol names it`, role: 'security' });
  }

  // ── Flows and situations ──
  const flowEntries = entries.filter((e) => e.type === 'flow');
  if (has('flows')) {
    const without = flowEntries.filter((e) => readSituations(e.data).situations.length === 0).map((e) => e.symbol).sort();
    out.flows = { total: flowEntries.length, withSituation: flowEntries.length - without.length, withoutSituation: without };
    gap({
      id: 'flows-no-situation',
      count: without.length,
      of: flowEntries.length,
      line: `flows: ${fmt(without.length)} of ${fmt(flowEntries.length)} have no situation, so nothing says what they should produce`,
      role: 'architect',
      ...(without[0] ? { first: without[0] } : {}),
    });
  }
  if (has('situations')) {
    const sit: NonNullable<Assessment['situations']> = { total: 0, confirmed: 0, realCase: 0, assumed: 0, ignored: 0, list: [] };
    // A believed source counts only with a ruling in the user home behind it; without one it is a claim, read as assumed.
    const ruled = ruledSituations(root);
    const claimedTargets: string[] = [];
    for (const entry of entries) {
      if (entry.type !== 'component' && entry.type !== 'flow') continue;
      const read = readSituations(entry.data);
      sit.ignored += read.ignored.length;
      for (const x of read.situations) {
        sit.total++;
        const claimedOnly = isBelievedSource(x.source) && !ruled(entry.symbol, x);
        if (claimedOnly) {
          sit.assumed++;
          sit.claimed = (sit.claimed ?? 0) + 1;
          claimedTargets.push(`${entry.symbol}/${x.id}`);
        } else if (x.source === 'confirmed') sit.confirmed++;
        else if (x.source === 'real-case') sit.realCase++;
        else sit.assumed++;
        sit.list.push({ target: `${entry.symbol}/${x.id}`, source: claimedOnly ? 'assumed' : x.source });
      }
    }
    out.situations = sit;
    gap({
      id: 'situations-assumed',
      count: sit.assumed,
      of: sit.total,
      line: `situations: ${fmt(sit.assumed)} of ${fmt(sit.total)} rest on an assumed expectation, so a check tagged to one preserves and does not verify`,
      role: 'architect',
      ...(sit.list.find((x) => x.source === 'assumed') ? { first: sit.list.find((x) => x.source === 'assumed')!.target } : {}),
    });
    gap({
      id: 'situations-claimed',
      count: sit.claimed ?? 0,
      of: sit.total,
      line: `situations: ${fmt(sit.claimed ?? 0)} claimed, not ruled: written confirmed or real-case with no ruling by a person, so read as assumed (a person runs \`paradigm situation confirm\`)`,
      role: 'architect',
      ...(claimedTargets[0] ? { first: claimedTargets[0] } : {}),
    });
    gap({ id: 'situations-unreadable', count: sit.ignored, of: sit.ignored, line: `situations: ${fmt(sit.ignored)} value${sit.ignored === 1 ? '' : 's'} a reader skipped or read as assumed (\`paradigm situation list\` names each)`, role: 'builder' });
  }

  // ── Tags ──
  const testSet = new Set(testFiles);
  if (has('tags')) {
    const t = { testFiles: testFiles.length, taggedFiles: 0, verifies: 0, preserves: 0, keepsOnly: 0, untaggedFiles: 0, valid: 0, invalid: 0, invalidList: [] as InvalidCheckTag[] };
    for (const [file, entry] of Object.entries(map.checks.byFile)) {
      if (!testSet.has(file)) continue;
      t.taggedFiles++;
      if (entry.role === 'verifies') t.verifies++;
      else if (entry.role === 'preserves') t.preserves++;
      else t.keepsOnly++;
    }
    t.untaggedFiles = t.testFiles - t.taggedFiles;
    if (narrowed) {
      t.invalidList = map.checks.invalid.filter((i) => testSet.has(i.file));
      t.invalid = t.invalidList.length;
      // One per obligation a file in the area is tagged to.
      for (const list of [...Object.values(map.checks.byObligation), ...Object.values(map.checks.behind)]) t.valid += list.filter((f) => testSet.has(f)).length;
    } else {
      t.invalidList = map.checks.invalid;
      t.invalid = map.stats.tags.invalid;
      t.valid = map.stats.tags.valid;
    }
    out.tags = t;
    gap({
      id: 'tests-untagged',
      count: t.untaggedFiles,
      of: t.testFiles,
      line: `tests: ${fmt(t.untaggedFiles)} of ${fmt(t.testFiles)} test files carry no valid tag, so the map cannot say what they check`,
      role: 'tester',
    });
    gap({ id: 'tags-invalid', count: t.invalid, of: t.invalid + t.valid, line: `tags: ${fmt(t.invalid)} name nothing real and are not counted`, role: 'tester', ...(t.invalidList[0] ? { first: `${t.invalidList[0].file}:${t.invalidList[0].line}` } : {}) });
  }

  // ── Prune candidates ──
  if (has('prune') && map.prune) {
    const p = map.prune;
    const candidates = narrowed ? p.candidates.filter((c) => testSet.has(c.file)) : p.candidates;
    const byReason: Record<PruneReason, number> = narrowed ? { untagged: 0, duplicate: 0, 'already-verified': 0, 'all-skipped': 0, 'no-tests': 0 } : { ...p.byReason };
    if (narrowed) for (const c of candidates) byReason[c.reason]++;
    out.prune = {
      total: narrowed ? candidates.length : p.total,
      byReason,
      candidates,
      ...(narrowed ? {} : { held: p.held }),
      taggedButSkipped: p.taggedButSkipped.filter((f) => testSet.has(f)),
      only: p.only.filter((f) => testSet.has(f)),
      signalsNotScanned: p.signalsNotScanned,
    };
    gap({
      id: 'tagged-but-skipped',
      count: out.prune.taggedButSkipped.length,
      of: out.tags?.taggedFiles ?? out.prune.taggedButSkipped.length,
      line: `tests: ${fmt(out.prune.taggedButSkipped.length)} tagged file${out.prune.taggedButSkipped.length === 1 ? '' : 's'} with every test skipped: the tags claim obligations nothing runs`,
      role: 'tester',
      ...(out.prune.taggedButSkipped[0] ? { first: out.prune.taggedButSkipped[0] } : {}),
    });
    if (p.signalsNotScanned > 0 && !narrowed) notLookedAt.push(`${fmt(p.signalsNotScanned)} test files outside TypeScript and JavaScript were not read for skipped or missing tests`);
    if (p.held.importsNotKnown > 0 && !narrowed) notLookedAt.push(`${fmt(p.held.importsNotKnown)} untagged test files whose imports are not known (no import scan, or a language it does not read) were not judged as prune candidates`);
  }

  // ── Ledger rows, and checks that cannot fire ──
  let testPathsMissing = 0;
  if (has('ledger') || has('cannotFire')) {
    try {
      const report = await ledgerReport(root, { aggregation, files });
      testPathsMissing = report.paths.missing.filter((m) => m.key === 'tests' || m.key === 'test').length;
      if (has('ledger')) {
        const unparsed = aggregation.errors.filter((e) => e.source === 'purpose' && e.kind === 'parse').length;
        out.ledger = { rows: report.rows.filter((r) => r.name !== 'Work map'), descriptionsOver: report.descriptions.over.length, pathsMissing: report.paths.missing.length, unparsedPurposeFiles: unparsed };
        gap({ id: 'descriptions-over-size', count: report.descriptions.over.length, of: report.descriptions.components, line: `ledger: ${fmt(report.descriptions.over.length)} component descriptions are over ${fmt(report.descriptions.threshold)} characters`, role: 'documentor', ...(report.descriptions.over[0] ? { first: report.descriptions.over[0].symbol } : {}) });
        gap({ id: 'paths-missing', count: report.paths.missing.length, of: report.paths.declared, line: `ledger: ${fmt(report.paths.missing.length)} of ${fmt(report.paths.declared)} declared paths name a file that is not there`, role: 'builder', ...(report.paths.missing[0] ? { first: `${report.paths.missing[0].symbol} -> ${report.paths.missing[0].path}` } : {}) });
        gap({ id: 'purpose-unparsed', count: unparsed, of: aggregation.purposeFiles.length, line: `ledger: ${fmt(unparsed)} .purpose file${unparsed === 1 ? ' does' : 's do'} not parse, so their symbols are in no index`, role: 'builder' });
      }
    } catch (e) {
      notLookedAt.push(`the ledger rows (description size, declared paths, edges): ${(e as Error).message}`);
    }
  }
  if (has('cannotFire')) {
    out.cannotFire = cannotFire(s, entries, narrowed ? 0 : testPathsMissing);
    gap({
      id: 'checks-cannot-fire',
      count: out.cannotFire.items.length,
      of: out.cannotFire.commands,
      line: `checks: ${fmt(out.cannotFire.items.length)} of ${fmt(out.cannotFire.commands)} \`checks\` commands name a file, folder or package script that is not there`,
      role: 'builder',
      ...(out.cannotFire.items[0] ? { first: `${out.cannotFire.items[0].symbol}: ${out.cannotFire.items[0].missing[0]}` } : {}),
    });
    notLookedAt.push('habits whose input is never supplied on their trigger path (the static table is not built yet)');
  }

  // ── Hooks and CI ──
  if (has('hooks')) {
    if (given.hooks) out.hooks = { rows: given.hooks.rows };
    else notLookedAt.push('hook state: the caller did not supply it (`paradigm doctor` shows it)');
  }
  if (has('ci')) {
    out.ci = ciState(root, files);
    notLookedAt.push('CI systems other than GitHub workflows');
  }

  // ── The tagging list for what the branch changed ──
  if (has('untagged')) {
    if (given.changed && 'files' in given.changed) out.untagged = untaggedFrom(s, { from: given.changed.base, files: given.changed.files });
    else notLookedAt.push(`symbols changed on this branch: ${given.changed ? given.changed.error : 'no list of changed files was supplied'}`);
  }

  // ── What no part of this assessment reads ──
  if (scope.kind === 'docs' || scope.kind === 'project') notLookedAt.push('docs and generated instructions (names of things that no longer exist, hand-edited generated docs, always-loaded size)');
  if (scope.kind === 'agents' || scope.kind === 'project') notLookedAt.push('agent definitions, project notes, their triggers and record of use');
  if (narrowed) notLookedAt.push('project-wide rows (hooks, CI, description size, declared paths, edges): run `paradigm refactor project quick`');
  if (has('obligations') || has('tags')) notLookedAt.push('whether any check passes, or ran: a tag says what a check claims');
  if (!s.testImporters && (narrowed || has('untagged'))) notLookedAt.push('which tests import a file: the import scan could not be taken, so tests are matched by folder and name only');

  out.gaps = gaps.sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
  return out;
}

// ── The report a person reads ────────────────────────────────────────────────

/** The one-line definition printed first, everywhere the command speaks (spec R1). */
export const REFACTOR_DEFINITION =
  "paradigm refactor: refactors this project's Paradigm layer (the ledger and symbols, the map between symbols and checks, generated docs and instructions, agent and note files) and lists what is left. It does not change source behaviour.";

/**
 * The assessment as a short report: the largest gaps first, then the damage
 * lines (what the project claims against what is held), what was not looked
 * at, and what a default run would do. Plain text, one line each.
 */
export function formatAssessment(a: Assessment): string[] {
  const lines: string[] = [];
  lines.push(`paradigm refactor ${a.scope.label} (quick)  ${a.generatedAt.slice(0, 10)}`);
  lines.push(REFACTOR_DEFINITION);
  const n = a.map.newerFiles;
  const mapState = a.map.source === 'memory'
    ? n === undefined ? 'built in memory' : `built in memory: ${fmt(n)} ${n === 1 ? 'file is' : 'files are'} newer than .paradigm/map.json`
    : `read from .paradigm/map.json (built ${a.map.generatedAt.slice(0, 16).replace('T', ' ')} UTC)`;
  lines.push(`Read-only: nothing was written and no model was called. The map was ${mapState}.`);
  if (a.area) lines.push(`Area: ${fmt(a.area.files)} source files, ${fmt(a.area.symbolsTotal)} symbols (${a.area.symbols.slice(0, 6).join(', ')}${a.area.symbolsTotal > 6 ? ', ...' : ''}), ${fmt(a.area.testFiles)} test files beside or tagged to them.`);

  if (a.sections.length === 0) {
    lines.push('');
    lines.push(`Nothing in scope \`${a.scope.kind}\` is assessed by this version.`);
  } else {
    lines.push('');
    lines.push('LARGEST GAPS');
    if (a.gaps.length === 0) lines.push('none counted');
    a.gaps.slice(0, 5).forEach((g, i) => lines.push(`${i + 1}. ${g.line}${g.first ? `; start with ${g.first}` : ''} (${g.role})`));
    if (a.gaps.length > 5) lines.push(`   and ${a.gaps.length - 5} smaller: ${a.gaps.slice(5).map((g) => `${g.id} ${fmt(g.count)}`).join(', ')}`);

    lines.push('');
    lines.push('DAMAGE  (claimed | held)');
    const row = (name: string, text: string): void => {
      lines.push(`${name.padEnd(11)} ${text}`);
    };
    if (a.tags) {
      const p = a.prune;
      row('tests', `${fmt(a.tags.testFiles)} files | ${fmt(a.tags.taggedFiles)} tagged: ${fmt(a.tags.verifies)} verify, ${fmt(a.tags.preserves)} preserve, ${fmt(a.tags.keepsOnly)} @keeps only; ${fmt(a.tags.untaggedFiles)} untagged; ${fmt(a.tags.invalid)} invalid tags${p ? `; ${fmt(p.total)} prune candidate${p.total === 1 ? '' : 's'} for a person to judge` : ''}`);
    }
    if (a.prune?.held) {
      const h = a.prune.held;
      row('', `of the untagged, left off the candidate list: ${fmt(h.onlyCheck)} may be the only check on what they import, ${fmt(h.named)} named by a .purpose, script or workflow, ${fmt(h.noImports)} import no project source, ${fmt(h.importsNotKnown)} imports not known, ${fmt(h.helper)} helpers${h.partlyTagged > 0 ? `; ${fmt(h.partlyTagged)} tagged files repeat another file's tags and have untagged tests of their own` : ''}`);
    }
    if (a.ci || a.prune) {
      const parts: string[] = [];
      if (a.ci) parts.push(`CI runs tests on pull requests: ${a.ci.testsOnPullRequests} (${a.ci.evidence})`);
      if (a.prune) parts.push(`${fmt(a.prune.only.length)} files with .only, ${fmt(a.prune.byReason['all-skipped'] + a.prune.taggedButSkipped.length)} with every test skipped`);
      row('running', parts.join(' | '));
    }
    if (a.hooks) for (const h of a.hooks.rows.slice(0, 4)) row('hooks', `${h.name}: ${h.message}`);
    if (a.ownership) {
      const c = a.ownership.components;
      const f = a.ownership.files;
      row('ledger', `${fmt(c.total)} components | ${fmt(c.explicit + c.derivedName)} own a file (${fmt(c.explicit)} explicit, ${fmt(c.derivedName)} by name); ${fmt(c.folder + c.none)} own none (${fmt(c.folder)} folder only, ${fmt(c.none)} nothing)${a.ledger ? `; ${fmt(a.ledger.descriptionsOver)} over size; ${fmt(a.ledger.pathsMissing)} paths missing; ${fmt(a.ledger.unparsedPurposeFiles)} .purpose unparsed` : ''}`);
      row('files', `${fmt(f.total)} source files | ${fmt(f.folder + f.noLedger)} owned by no component (${fmt(f.folder)} folder only, ${fmt(f.noLedger)} with no .purpose above), in ${fmt(a.ownership.unownedByFolder.length)} folders`);
    }
    if (a.flows || a.situations) {
      const fl = a.flows;
      const si = a.situations;
      row('flows', `${fl ? `${fmt(fl.total)} | ${fmt(fl.withSituation)} have a situation` : ''}${fl && si ? '; ' : ''}${si ? `situations ${fmt(si.total)}: ${fmt(si.confirmed)} confirmed, ${fmt(si.realCase)} real-case, ${fmt(si.assumed)} assumed${si.ignored > 0 ? `; ${fmt(si.ignored)} values unreadable` : ''}` : ''}`);
    }
    if (a.obligations) {
      const o = a.obligations;
      row('obligations', `${fmt(o.total)} | verifies ${fmt(o.verifies)}, preserves ${fmt(o.preserves)}${o.handlerOnly > 0 ? ` (${fmt(o.handlerOnly)} handler only)` : ''}, none-tagged ${fmt(o.noneTagged)}`);
      row('', `tagged, by the kind of symbol: ${(['component', 'flow', 'gate', 'signal'] as const).map((k) => `${k} ${fmt(o.byKind[k].total - o.byKind[k].noneTagged)} of ${fmt(o.byKind[k].total)}`).join(', ')}`);
      if (o.gates.total > 0) row('gates', `${fmt(o.gates.total)} | ${fmt(o.gates.bothCases)} have both an allowed and a refused check`);
    }
    if (a.waysIn) {
      const w = a.waysIn;
      const kinds = Object.keys(w.byKind).sort().map((k) => `${k} ${fmt(w.byKind[k].total)}`).join(', ');
      row('ways in', `${fmt(w.derived)} derived${kinds ? ` (${kinds})` : ''}, ${fmt(w.recorded)} recorded | checked through the real entry ${fmt(w.checks.real)}, behind the handler ${fmt(w.checks.behind)}, none ${fmt(w.checks.none)}; ${fmt(w.flows.noneRecorded)} of ${fmt(w.flows.total)} flows none-recorded; ${fmt(w.refusalsNoGate)} refusals with no gate`);
    }
    if (a.cannotFire) {
      const c = a.cannotFire;
      row('cannot fire', `${fmt(c.commands)} checks commands | ${fmt(c.items.length)} name something that is not there; ${fmt(c.notJudged)} not judged; ${fmt(c.testPathsMissing)} tests paths missing`);
      for (const item of c.items.slice(0, 3)) row('', `${item.symbol}: ${item.missing.slice(0, 2).join(', ')}`);
    }
    if (a.untagged) {
      const u = a.untagged.totals;
      row('this branch', `against ${a.untagged.from}: ${fmt(a.untagged.changedFiles)} files changed, ${fmt(u.symbols)} symbols own them | ${fmt(u.tagged)} of ${fmt(u.obligations)} obligations tagged, ${fmt(u.noneTagged)} none-tagged; ${fmt(a.untagged.unowned.length)} changed source files nobody owns (counted: the commits since ${a.untagged.from} and the tracked edits; untracked files and Paradigm session and generated state are left out)`);
    }
    if (a.obligations?.noneTaggedKeys && a.obligations.noneTaggedKeys.length > 0) {
      lines.push('');
      lines.push('NO TAGGED CHECK');
      for (const key of a.obligations.noneTaggedKeys.slice(0, 15)) lines.push(`  ${key}`);
      if (a.obligations.noneTagged > 15) lines.push(`  (+${fmt(a.obligations.noneTagged - 15)} more: paradigm internal map --untagged --for ${a.scope.label})`);
    }
    if (a.prune && a.prune.candidates.length > 0) {
      lines.push('');
      lines.push('PRUNE CANDIDATES  (for a person to judge; nothing deletes a test)');
      for (const c of a.prune.candidates.slice(0, 5)) lines.push(`  ${c.file}  [${c.reason}${c.signal ? ', a signal' : ''}]`);
      if (a.prune.total > 5) lines.push(`  (+${fmt(a.prune.total - 5)} more: paradigm migrate --worklist)`);
    }
  }

  lines.push('');
  lines.push('NOT LOOKED AT');
  for (const n of a.notLookedAt) lines.push(`- ${n}`);
  if (a.waysIn) for (const n of a.waysIn.notScanned.slice(0, 3)) lines.push(`- ${n}`);

  const items = Object.values(a.worklist).reduce((sum, n) => sum + n, 0);
  lines.push('');
  lines.push('A DEFAULT RUN WOULD  (paradigm refactor, with no depth word)');
  lines.push('- run `paradigm migrate` on a branch, then this assessment again');
  lines.push('- write the report to .paradigm/refactor/report.md and report.json (gitignored)');
  lines.push(`- list the ${fmt(items)} derived worklist items (${Object.entries(a.worklist).map(([k, n]) => `${k} ${fmt(n)}`).join(', ') || 'none'}); today: paradigm migrate --worklist`);
  return lines;
}
