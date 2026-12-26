/**
 * paradigm migrate — the migration engine (#migration-runner).
 *
 * `migrateRoot` is the ONE implementation of "bring this root up to the
 * installed CLI". The CLI command, `--all`, `--home` and (through the CLI's
 * --json output) the MCP apply op all call it. It prints nothing: it returns a
 * MigrateReport and the callers render it.
 *
 * A run: check every step of the scope in order (oldest version first,
 * evergreen last), apply the pending automatic ones, then check and apply the
 * follow-ups (regenerated instruction files, the reindex) against the tree as
 * the earlier steps left it. Without `apply` nothing is written at all.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { createHash } from 'node:crypto';
import type {
  MigrateOptions,
  MigrateReport,
  MigrationCheckResult,
  MigrationContext,
  MigrationScope,
  MigrationState,
  MigrationStep,
  StepReport,
  StoredWorklistItem,
  WorklistItem,
} from './types.js';
import { BACKUP_DIR, CLI_PACKAGE_JSON, CLI_VERSION, backupDirFor, homeRoot, loadMigrationState, stepsFor } from './detector.js';
import { atomicWrite, paradigmDirProblem } from './safe-fs.js';
import { migrationStateProblem } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { countByKind, derivedItems, liveStoredItems, mergeEmitted } from './worklist.js';
import { isManagedIgnore } from '../../core/session-markers-gitignore.js';
import { storedWorklist, writeMigrateStatusCache } from '../../../../paradigm-mcp/src/utils/migrate-state.js';

export interface RunOptions extends MigrateOptions {
  /** Default `project`. */
  scope?: MigrationScope;
  /** Test seam: the steps to run instead of the shipped registry. */
  registry?: readonly MigrationStep[];
}

/** The full result of a run: the report plus the worklist items behind its counts. */
export interface MigrateResult {
  report: MigrateReport;
  worklist: StoredWorklistItem[];
}

/**
 * Save migration state to `<root>/.paradigm/migrate.yaml`, stamped with this
 * CLI's version. Key order is fixed and the worklist sorted, so the file only
 * changes when its content does.
 */
export function saveMigrationState(rootDir: string, state: MigrationState): void {
  state.cliVersion = CLI_VERSION;
  state.lastMigrated = new Date().toISOString();
  const doc: Record<string, unknown> = {
    version: state.version,
    cliVersion: state.cliVersion,
    lastMigrated: state.lastMigrated,
    ...(state.created ? { created: state.created } : {}),
    applied: state.applied,
  };
  if (state.templates && Object.keys(state.templates).length > 0) {
    doc.templates = Object.fromEntries(Object.entries(state.templates).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  if (state.worklist && state.worklist.length > 0) doc.worklist = state.worklist;
  // Temp file then rename, and never through a symbolic link (#safe-write): a run that dies leaves the old state whole.
  atomicWrite(rootDir, '.paradigm/migrate.yaml', yaml.dump(doc, { indent: 2, lineWidth: 160, noRefs: true, sortKeys: false, quotingType: '"' }));
}

/**
 * Run `fn` with stdout silenced. The commands the steps call (sync, hooks
 * install, reindex) print for a person at a terminal; a migration run renders
 * its own summary, and --json must be one parseable document.
 */
async function muted<T>(verbose: boolean, fn: () => Promise<T>): Promise<T> {
  if (verbose) return fn();
  // stderr too: the loaders warn about files they cannot parse, once per call, and a
  // step's failure comes back as its result, not as a line on the terminal.
  const out = process.stdout.write;
  const err = process.stderr.write;
  const { log, info, warn, error } = console;
  process.stdout.write = (() => true) as typeof process.stdout.write;
  process.stderr.write = (() => true) as typeof process.stderr.write;
  console.log = console.info = console.warn = console.error = () => undefined;
  try {
    return await fn();
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
    Object.assign(console, { log, info, warn, error });
  }
}

// ─── What changed on disk ───────────────────────────────────────────

// `migrate-backup` and `refactor` ignore themselves in git: a backup and the refactor report are never "files changed".
const SKIP_DIRS = new Set(['node_modules', 'backups', 'migrate-backup', 'refactor', '.brief', '.sessions', 'worktrees', 'sentinel', '.git']);
const PROJECT_WATCH = ['.paradigm', '.claude', '.cursor', '.github'];
const HOME_WATCH = ['.paradigm/agents', '.paradigm/notebooks', '.paradigm/protocols', '.paradigm/habits'];

function fingerprint(file: string): string {
  try {
    const st = fs.statSync(file);
    if (st.size > 1_000_000) return `big:${st.size}:${st.mtimeMs}`;
    return createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return 'unreadable';
  }
}

/** Fingerprints of the files a migration can touch, keyed by path relative to the root. Generated, gitignored state is left out. */
function snapshot(rootDir: string, scope: MigrationScope): Map<string, string> {
  const out = new Map<string, string>();
  const rel = (abs: string) => path.relative(rootDir, abs).split(path.sep).join('/');
  const addFile = (abs: string) => {
    const r = rel(abs);
    if (r.startsWith('.paradigm/') && isManagedIgnore(r.slice('.paradigm/'.length))) return;
    out.set(r, fingerprint(abs));
  };
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(abs); }
      else if (e.isFile()) addFile(abs);
    }
  };
  const top = (dir: string) => {
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isFile()) addFile(path.join(dir, e.name));
    } catch { /* absent */ }
  };
  if (scope === 'home') {
    top(path.join(rootDir, '.paradigm'));
    for (const d of HOME_WATCH) walk(path.join(rootDir, d));
  } else {
    top(rootDir);
    for (const d of PROJECT_WATCH) walk(path.join(rootDir, d));
  }
  return out;
}

function diffSnapshots(before: Map<string, string>, after: Map<string, string>): string[] {
  const changed: string[] = [];
  for (const [file, print] of after) if (before.get(file) !== print) changed.push(file);
  for (const file of before.keys()) if (!after.has(file)) changed.push(`${file} (removed)`);
  return changed.sort();
}

function listBackups(rootDir: string): string[] {
  try { return fs.readdirSync(path.join(rootDir, BACKUP_DIR)).filter((n) => n !== '.gitignore').sort(); } catch { return []; }
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

// ─── The run ────────────────────────────────────────────────────────

/**
 * Check, and with `options.apply` migrate, one root. `rootDir` is a project
 * root, or the user's home folder when `scope` is `home`. Never throws for a
 * failing step: the step is reported as an error and the run goes on.
 */
export async function migrateRoot(rootDir: string, options: RunOptions = {}): Promise<MigrateResult> {
  const scope: MigrationScope = options.scope ?? 'project';
  // A `.paradigm` that is a symbolic link, or resolves outside the root, is not
  // migrated and not read: every write would land somewhere the caller did not name.
  // A migrate.yaml that is there and cannot be read is not a first run (Judge
  // N3): the run stops and says so, before any step looks at the tree.
  const problem = paradigmDirProblem(rootDir) ?? migrationStateProblem(rootDir);
  if (problem) {
    return {
      report: {
        root: rootDir, scope, dryRun: true, configVersion: 'unknown', cliVersion: CLI_VERSION, migratedWith: null, pending: 0, steps: [],
        filesChanged: [], filesLeft: [], backups: [], worklist: { total: 0, byKind: {}, stored: 0, derived: 0 }, homePending: 0,
        refused: problem, errors: 0, upToDate: false,
      },
      worklist: [],
    };
  }
  const steps = stepsFor(scope, options.registry);
  const applying = options.apply === true && !options.dryRun && !options.status && !options.refreshStatus;
  const verbose = options.verbose === true && !options.json;
  const existing = loadMigrationState(rootDir);
  const ctx: MigrationContext = { scope, appliedThisRun: [], wouldApply: [], state: existing, cliVersion: CLI_VERSION, backupDir: backupDirFor(rootDir), verbose: options.verbose === true, allowWiderPermissions: options.allowWiderPermissions === true };
  const appliedIds = new Set(existing?.applied.map((a) => a.id) ?? []);
  const now = new Date().toISOString();

  const selected = (step: MigrationStep): boolean => {
    if (options.only && options.only.length > 0 && !options.only.includes(step.id)) return false;
    if (options.category && step.category !== options.category) return false;
    if (options.noSync && step.followUp) return false;
    return true;
  };
  const filtered = Boolean((options.only && options.only.length > 0) || options.category || options.noSync);

  const before = applying ? snapshot(rootDir, scope) : new Map<string, string>();
  const backupsBefore = applying ? listBackups(rootDir) : [];

  const reports: StepReport[] = [];
  const stepFiles: string[] = [];
  const filesLeft: string[] = [];
  const emitted = new Map<string, WorklistItem[]>();
  const templates: Record<string, string> = {};
  const bootstrap: MigrationState['applied'] = [];
  const nextApplied = new Map((existing?.applied ?? []).map((a) => [a.id, a]));
  let pending = 0;
  let errors = 0;
  let remaining = 0;
  const remainingIds: string[] = [];

  const base = (step: MigrationStep) => ({ id: step.id, introducedIn: step.introducedIn, category: step.category, auto: step.auto, ...(step.followUp ? { followUp: true } : {}) });

  const handle = async (step: MigrationStep): Promise<void> => {
    const evergreen = step.introducedIn === 'evergreen';
    let check: MigrationCheckResult;
    try {
      check = await muted(verbose, () => step.check(rootDir, ctx));
    } catch (err) {
      if (!selected(step)) return;
      errors++;
      reports.push({ ...base(step), status: 'error', message: `check failed: ${(err as Error).message}` });
      return;
    }
    // First run: a versioned step the tree does not need is recorded as applied, so it is never re-checked.
    if (!existing && !evergreen && !check.needed) bootstrap.push({ id: step.id, appliedAt: now, cliVersion: CLI_VERSION });
    if (!selected(step)) return;
    const isPending = options.force ? true : (!appliedIds.has(step.id) || evergreen) && check.needed;
    if (!isPending) return;

    // An advisory (manual) step is listed for a person but is not counted as a pending step (#migrate-advisory).
    if (!step.auto) {
      reports.push({ ...base(step), status: 'manual', message: check.reason, ...(check.details ? { details: check.details } : {}) });
      return;
    }
    pending++;

    if (!applying) {
      remaining++;
      remainingIds.push(step.id);
      let message = check.reason;
      // --status and the cache refresh stop at the check; a dry run also asks the step what it would do.
      if (!options.status && !options.refreshStatus) {
        // The follow-ups are checked against the tree as the steps would leave it (see reindex's check).
        ctx.wouldApply?.push(step.id);
        try {
          const would = await muted(verbose, () => step.apply(rootDir, { ...options, dryRun: true }, ctx));
          if (would.message) message = would.message;
          stepFiles.push(...(would.filesCreated ?? []), ...(would.filesModified ?? []));
          filesLeft.push(...(would.filesLeft ?? []));
        } catch (err) {
          message = `${check.reason} (the dry run of this step failed: ${(err as Error).message})`;
        }
      }
      reports.push({ ...base(step), status: 'would-apply', message, ...(check.details ? { details: check.details } : {}) });
      return;
    }

    try {
      const result = await muted(verbose, () => step.apply(rootDir, { ...options, dryRun: false }, ctx));
      filesLeft.push(...(result.filesLeft ?? []));
      if (result.status === 'applied') {
        ctx.appliedThisRun.push(step.id);
        nextApplied.set(step.id, { id: step.id, appliedAt: now, cliVersion: CLI_VERSION });
        stepFiles.push(...(result.filesCreated ?? []), ...(result.filesModified ?? []));
        Object.assign(templates, result.templates ?? {});
        if (result.worklist && result.worklist.length > 0) emitted.set(step.id, result.worklist);
        reports.push({ ...base(step), status: 'applied', message: result.message, ...(check.details ? { details: check.details } : {}) });
      } else if (result.status === 'error') {
        errors++;
        remaining++;
        remainingIds.push(step.id);
        reports.push({ ...base(step), status: 'error', message: result.message });
      } else {
        reports.push({ ...base(step), status: 'skipped', message: result.message });
      }
    } catch (err) {
      errors++;
      remaining++;
      remainingIds.push(step.id);
      reports.push({ ...base(step), status: 'error', message: (err as Error).message });
    }
  };

  // Main steps first; follow-ups are checked after, against what the main steps left.
  for (const step of steps.filter((s) => !s.followUp)) await handle(step);
  for (const step of steps.filter((s) => s.followUp)) await handle(step);

  // ─── State and worklist ────────────────────────────────────────────
  const live = await muted(verbose, () => liveStoredItems(rootDir, existing, steps));
  const stored = mergeEmitted(live, emitted);
  const storedBefore = storedWorklist(existing);
  const nextTemplates = { ...(existing?.templates ?? {}), ...templates };
  const stateChanges =
    steps.length > 0 && (
      !existing
      || existing.cliVersion !== CLI_VERSION
      || ctx.appliedThisRun.length > 0
      || Object.keys(templates).length > 0
      || JSON.stringify(stored) !== JSON.stringify(storedBefore.map(({ derived: _d, ...rest }) => rest))
    );

  if (applying && stateChanges) {
    const state: MigrationState = {
      version: existing?.version ?? '1.0',
      cliVersion: CLI_VERSION,
      lastMigrated: now,
      ...(existing?.created ? { created: existing.created } : {}),
      applied: existing ? [...nextApplied.values()] : [...bootstrap, ...[...nextApplied.values()].filter((a) => !bootstrap.some((b) => b.id === a.id))],
      templates: nextTemplates,
      worklist: stored,
    };
    saveMigrationState(rootDir, state);
    ctx.state = state;
  }

  const derived = options.refreshStatus ? [] : await muted(verbose, () => derivedItems(rootDir, steps.filter(selected), ctx));
  const worklist = [...stored, ...derived];

  // ─── Files ─────────────────────────────────────────────────────────
  let filesChanged: string[];
  let backups: string[] = [];
  if (applying) {
    const onDisk = diffSnapshots(before, snapshot(rootDir, scope));
    // Steps also report what the snapshot cannot see (git hooks live in .git/).
    filesChanged = unique([...onDisk, ...stepFiles.filter((f) => f.startsWith('git hook ') || f.includes(' (untracked'))]);
    backups = listBackups(rootDir).filter((b) => !backupsBefore.includes(b)).map((b) => `${BACKUP_DIR}/${b}`);
  } else {
    filesChanged = unique([...stepFiles, ...(stateChanges ? ['.paradigm/migrate.yaml'] : [])]);
  }

  // ─── The status cache the SessionStart hook reads ──────────────────
  // Always the unfiltered count: a run limited by --only, --category or --no-sync
  // measures every step again (read-only) before it writes, so the startup notice never shows a filtered number.
  if (scope === 'project' && (applying || options.refreshStatus)) {
    const measured = filtered ? await measureUnfiltered(rootDir, options) : { pending: remaining, pendingSteps: remainingIds };
    writeMigrateStatusCache(rootDir, {
      cliVersion: CLI_VERSION,
      pending: measured.pending,
      migratedWith: (applying ? ctx.state?.cliVersion : existing?.cliVersion) ?? 'never',
      cliPackageJson: CLI_PACKAGE_JSON,
      pendingSteps: measured.pendingSteps,
    });
  }

  let homePending = 0;
  if (scope === 'project' && !options.refreshStatus) homePending = await countHomePending(options.registry);

  const report: MigrateReport = {
    root: rootDir,
    scope,
    dryRun: !applying,
    configVersion: readConfigVersion(rootDir),
    cliVersion: CLI_VERSION,
    migratedWith: existing?.cliVersion ?? null,
    pending,
    steps: reports,
    filesChanged,
    filesLeft: unique(filesLeft),
    backups,
    worklist: { total: worklist.length, byKind: countByKind(worklist), stored: stored.length, derived: derived.length },
    homePending,
    errors,
    upToDate: pending === 0 && errors === 0,
  };
  return { report, worklist };
}

/**
 * The pending steps of every step in the scope, unfiltered, measured read-only
 * (a status run: checks only, nothing written). The cache after an apply reads it.
 */
async function measureUnfiltered(rootDir: string, options: RunOptions): Promise<{ pending: number; pendingSteps: string[] }> {
  const full = await migrateRoot(rootDir, {
    ...options,
    only: undefined,
    category: undefined,
    noSync: false,
    status: true,
    apply: false,
    dryRun: true,
    refreshStatus: false,
    scope: 'project',
  });
  const ids = full.report.steps.filter((s) => s.status === 'would-apply').map((s) => s.id);
  return { pending: ids.length, pendingSteps: ids };
}

/**
 * How many home-scope steps are pending. Read-only: a project migrate reports
 * this number and NEVER runs them (`~/.paradigm` is shared with projects that
 * may still be on the previous release). Nothing is read when no home step is
 * registered.
 */
export async function countHomePending(registry?: readonly MigrationStep[]): Promise<number> {
  const steps = stepsFor('home', registry);
  if (steps.length === 0) return 0;
  const home = homeRoot();
  const state = loadMigrationState(home);
  const applied = new Set(state?.applied.map((a) => a.id) ?? []);
  const ctx: MigrationContext = { scope: 'home', appliedThisRun: [], state, cliVersion: CLI_VERSION, backupDir: backupDirFor(home) };
  let n = 0;
  for (const step of steps) {
    if (applied.has(step.id) && step.introducedIn !== 'evergreen') continue;
    try {
      if ((await muted(false, () => step.check(home, ctx))).needed) n++;
    } catch {
      /* cannot check: not counted */
    }
  }
  return n;
}

function readConfigVersion(rootDir: string): string {
  try {
    const config = yaml.load(fs.readFileSync(path.join(rootDir, '.paradigm', 'config.yaml'), 'utf8')) as Record<string, unknown> | null;
    return String(config?.version ?? 'unknown');
  } catch {
    return 'unknown';
  }
}
