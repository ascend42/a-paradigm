/**
 * paradigm migrate --all — every Paradigm project on this machine (#migrate-all).
 *
 * Discovery reads RECORDS, it does not walk the disk: the projects the machine
 * already knows are the session folders the MCP server writes,
 * `~/.paradigm/sessions/<hash>/_project-meta.json` ({ name, path, lastSeen }).
 * That is the one record that stores a project's path (the learning home keys
 * projects by a hash of the repository identity and holds no path). `--root
 * <dir>` adds a folder to look under, two levels deep. A disk walk would be
 * slow and would find vendored copies and scratch folders.
 *
 * `--all` alone is a dry run. `--all --apply` writes into other repositories,
 * so: the home is NEVER written from here (its steps are checked and reported
 * with the command that applies them, `paradigm migrate --home --apply`); a
 * project whose `.paradigm/config.yaml` cannot be read, or whose `.paradigm`
 * is a symbolic link, is skipped and reported; discovery is bounded
 * (DISCOVERY_MAX projects, SCAN_DIR_MAX folders per `--root`) and listed
 * before anything runs; a project with uncommitted changes to
 * tracked files is skipped (unless --allow-dirty), except when the only such
 * changes are Paradigm's own session-written files (event logs, the work log,
 * breadcrumbs: isSessionWritten in git.ts), which are left as they are and
 * never committed; in a git repository the
 * work happens on a new branch `paradigm/migrate-<cli version>` (unless
 * --no-branch), and the original branch is restored when nothing changed;
 * nothing is committed without --commit; nothing is ever pushed. A project
 * whose migration throws is reported and the run goes on.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { MigrateReport, MigrationStep } from './types.js';
import { CLI_VERSION, homeRoot, stepsFor } from './detector.js';
import { migrateRoot, type RunOptions } from './runner.js';
import { commitFiles, commitMessage, createBranch, gitState, migrateBranchName, porcelain, restoreBranch } from './git.js';

export interface DiscoveredProject {
  /** Real path of the project root. */
  path: string;
  name: string;
  source: 'record' | 'root';
}

export interface Discovery {
  projects: DiscoveredProject[];
  /** Candidates left out, with the reason (missing paths are not listed: a stale record is not news). */
  skipped: { path: string; reason: string }[];
}

/** The most projects one `--all` run takes on, and the most folders one `--root` scan opens. Past either, the rest is reported as left out. */
export const DISCOVERY_MAX = 500;
export const SCAN_DIR_MAX = 5000;

function real(p: string): string | null {
  try { return fs.realpathSync.native(p); } catch { return null; }
}

function isProject(dir: string): boolean {
  return fs.existsSync(path.join(dir, '.paradigm', 'config.yaml'));
}

function tempRoots(): string[] {
  const roots = [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders', '/var/tmp'];
  return [...new Set(roots.flatMap((r) => [r, real(r)]).filter((r): r is string => !!r))];
}

function under(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** The main checkout a linked git worktree belongs to (`.git` is a file naming `<main>/.git/worktrees/<name>`); null otherwise. */
function worktreeMain(dir: string): string | null {
  try {
    const dotGit = path.join(dir, '.git');
    if (!fs.statSync(dotGit).isFile()) return null;
    const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return null;
    const gitDir = path.resolve(dir, m[1].trim());
    const at = gitDir.split(path.sep).join('/').lastIndexOf('/.git/worktrees/');
    return at < 0 ? null : real(gitDir.slice(0, at));
  } catch {
    return null;
  }
}

/** Directories under `root` (itself, its children, their children) that hold `.paradigm/config.yaml`. */
function scanRoot(root: string): string[] {
  const found: string[] = [];
  let opened = 0;
  const visit = (dir: string, depth: number): void => {
    if (isProject(dir)) found.push(dir);
    if (depth === 0 || ++opened > SCAN_DIR_MAX) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      // isDirectory() is false for a symbolic link: a scan never follows one out of the folder it was given.
      if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.')) continue;
      visit(path.join(dir, e.name), depth - 1);
    }
  };
  visit(root, 2);
  return found;
}

/** Paths recorded in `<home>/.paradigm/sessions/<hash>/_project-meta.json`. */
function recordedPaths(home: string): string[] {
  const sessions = path.join(home, '.paradigm', 'sessions');
  const out: string[] = [];
  let dirs: string[];
  try { dirs = fs.readdirSync(sessions); } catch { return out; }
  for (const d of dirs) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(sessions, d, '_project-meta.json'), 'utf8')) as { path?: unknown };
      if (typeof meta.path === 'string' && path.isAbsolute(meta.path)) out.push(meta.path);
    } catch {
      /* no meta, or not JSON: not a record */
    }
  }
  return out;
}

/**
 * The Paradigm projects on this machine: the recorded ones plus any under
 * `roots`, de-duplicated by real path. Left out: paths that no longer exist or
 * hold no `.paradigm/config.yaml`, temp directories, anything inside
 * node_modules, the home folder itself, and a git worktree of another listed
 * project. Read-only.
 */
export function discoverProjects(opts: { roots?: string[]; home?: string; tempDirs?: string[] } = {}): Discovery {
  const home = opts.home ?? homeRoot();
  const homeReal = real(home) ?? home;
  const temps = opts.tempDirs ?? tempRoots();
  const candidates = new Map<string, DiscoveredProject>();
  const skipped: Discovery['skipped'] = [];
  const consider = (p: string, source: DiscoveredProject['source']): void => {
    const r = real(p);
    if (!r || candidates.has(r) || !isProject(r)) return;
    if (r === homeReal) return;
    if (r.split(path.sep).includes('node_modules')) { skipped.push({ path: r, reason: 'inside node_modules' }); return; }
    // An explicit --root is the user's choice, even under a temp folder.
    if (source === 'record' && temps.some((t) => under(r, t))) { skipped.push({ path: r, reason: 'temp directory' }); return; }
    candidates.set(r, { path: r, name: path.basename(r), source });
  };
  for (const p of recordedPaths(home)) consider(p, 'record');
  for (const root of opts.roots ?? []) for (const p of scanRoot(path.resolve(root))) consider(p, 'root');

  const projects: DiscoveredProject[] = [];
  for (const project of candidates.values()) {
    const main = worktreeMain(project.path);
    const inside = [...candidates.keys()].find((other) => other !== project.path && under(project.path, path.join(other, '.claude', 'worktrees')));
    if ((main && main !== project.path && candidates.has(main)) || inside) {
      skipped.push({ path: project.path, reason: `worktree of ${path.basename(main ?? inside ?? '')}` });
      continue;
    }
    projects.push(project);
  }
  projects.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : a.path < b.path ? -1 : 1));
  for (const extra of projects.splice(DISCOVERY_MAX)) skipped.push({ path: extra.path, reason: `over the ${DISCOVERY_MAX} projects one run takes on` });
  return { projects, skipped };
}

/** What home-scope steps would consider: counts only, nothing is opened for writing. */
export interface HomeInventory {
  agents: number;
  notebookEntries: number;
  habits: number;
}

export function homeInventory(home: string = homeRoot()): HomeInventory {
  const dir = path.join(home, '.paradigm');
  const list = (d: string): string[] => { try { return fs.readdirSync(d); } catch { return []; } };
  const agents = list(path.join(dir, 'agents')).filter((f) => f.endsWith('.agent')).length;
  let notebookEntries = 0;
  for (const agent of list(path.join(dir, 'notebooks'))) {
    notebookEntries += list(path.join(dir, 'notebooks', agent)).filter((f) => /\.ya?ml$/.test(f)).length;
  }
  let habits = list(path.join(dir, 'habits')).filter((f) => f.endsWith('.habit')).length;
  try {
    const doc = yaml.load(fs.readFileSync(path.join(dir, 'habits.yaml'), 'utf8')) as { habits?: unknown } | null;
    if (Array.isArray(doc?.habits)) habits += doc.habits.length;
  } catch { /* none */ }
  return { agents, notebookEntries, habits };
}

export interface AllRow {
  project: string;
  path: string;
  configVersion: string;
  migratedWith: string | null;
  pending: number;
  /** One short phrase: `up to date`, `would apply 3`, `migrated on paradigm/migrate-9.0.0`, `skipped: ...`, `error: ...`. */
  result: string;
  outcome: 'up-to-date' | 'would-apply' | 'migrated' | 'skipped' | 'error';
  report?: MigrateReport;
}

export interface AllResult {
  cliVersion: string;
  dryRun: boolean;
  home: { inventory: HomeInventory; steps: number; pending: number; result: string; report?: MigrateReport };
  rows: AllRow[];
  skipped: Discovery['skipped'];
  /** Projects (or the home) whose migration threw or had a failing step. */
  errors: number;
}

/** Why a project's config cannot be read, or null when it reads as a YAML mapping. Read-only; the file is data, never executed. */
export function configProblem(projectPath: string): string | null {
  const file = path.join(projectPath, '.paradigm', 'config.yaml');
  try {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink()) return '.paradigm/config.yaml is a symbolic link';
    if (st.size > 1024 * 1024) return '.paradigm/config.yaml is over 1 MB';
    const doc = yaml.load(fs.readFileSync(file, 'utf8'));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return '.paradigm/config.yaml is not a YAML mapping';
    return null;
  } catch (err) {
    return `.paradigm/config.yaml could not be read (${String((err as Error).message).split('\n')[0].slice(0, 80)})`;
  }
}

export interface AllOptions extends RunOptions {
  /** A discovery the caller already made (the CLI lists it before the run starts). */
  discovery?: Discovery;
  /** Test seam: the home folder (default: the user's). */
  homeDir?: string;
  /** Test seam: what counts as a temp directory (default: the OS temp folders). Test fixtures live under the OS temp folder. */
  tempDirs?: string[];
}

function describe(report: MigrateReport): string {
  const applied = report.steps.filter((s) => s.status === 'applied').length;
  const manual = report.steps.filter((s) => s.status === 'manual').length;
  return [`${applied} step${applied === 1 ? '' : 's'}`, `${report.filesChanged.length} file${report.filesChanged.length === 1 ? '' : 's'}`, ...(manual ? [`${manual} manual`] : [])].join(', ');
}

/** How the table names a tree whose only uncommitted tracked changes are Paradigm's session-written files. */
export const SESSION_LOGS_NOTE = 'clean (session logs changed)';

/** Migrate one project of an `--all --apply` run, with the branch and commit rules. Throws only what migrateRoot throws. */
async function applyOne(project: DiscoveredProject, options: AllOptions): Promise<AllRow> {
  const base = { project: project.name, path: project.path };
  const before = gitState(project.path);
  const preview = (await migrateRoot(project.path, { ...options, apply: false, status: true, json: true })).report;
  const row = { ...base, configVersion: preview.configVersion, migratedWith: preview.migratedWith, pending: preview.pending };
  if (preview.refused) return { ...row, result: `skipped: ${preview.refused}`, outcome: 'skipped', report: preview };
  if (preview.pending === 0 && preview.migratedWith === CLI_VERSION) {
    return { ...row, result: 'up to date', outcome: 'up-to-date', report: preview };
  }
  // Only Paradigm's own session-written files changed (event logs, the work
  // log, breadcrumbs): not work in progress, so the project is migrated. Those
  // files are left as they are and never go into the migration commit.
  const sessionLogsOnly = before.repo && before.dirty && before.dirtyOnlySessionLogs;
  if (before.repo && before.dirty && !sessionLogsOnly && !options.allowDirty) {
    const where = before.dirtyOnlyParadigm ? ', all under .paradigm/' : '';
    return { ...row, result: `skipped: uncommitted changes to tracked files${where} (commit them, or pass --allow-dirty)`, outcome: 'skipped', report: preview };
  }
  const branchName = migrateBranchName(CLI_VERSION);
  let created = false;
  if (before.repo && options.branch !== false && before.branch !== branchName) {
    const made = createBranch(project.path, branchName);
    if (!made.ok) return { ...row, result: `skipped: ${made.reason}`, outcome: 'skipped', report: preview };
    created = true;
  }
  const treeBefore = before.repo ? porcelain(project.path) : '';
  let report: MigrateReport;
  try {
    report = (await migrateRoot(project.path, { ...options, apply: true, dryRun: false, status: false, json: true })).report;
  } catch (err) {
    if (created && porcelain(project.path) === treeBefore) restoreBranch(project.path, before, branchName);
    throw err;
  }
  const changed = before.repo ? porcelain(project.path) !== treeBefore : report.filesChanged.length > 0;
  if (created && !changed) restoreBranch(project.path, before, branchName);
  const where = !before.repo ? ' (not a git repository)' : created && changed ? ` on ${branchName}` : before.branch ? ` on ${before.branch}` : '';
  let note = '';
  if (options.commit && before.repo && changed) {
    const leave = new Set(before.sessionLogPaths);
    const files = report.filesChanged
      .filter((f) => !f.startsWith('git hook '))
      .map((f) => f.replace(/ \((removed|untracked, kept on disk)\)$/, ''))
      .filter((f) => !leave.has(f));
    const done = commitFiles(project.path, files, commitMessage(CLI_VERSION, report.steps.filter((s) => s.status === 'applied').map((s) => `${s.id}: ${s.message}`)));
    note = 'error' in done ? `; commit failed: ${done.error}` : done.commit ? `; committed ${done.commit}` : '; nothing to commit';
  } else if (before.repo && changed) {
    note = '; not committed';
  }
  if (report.errors > 0) {
    const failed = report.steps.filter((s) => s.status === 'error').map((s) => s.id).join(', ');
    return { ...row, result: `error: ${failed} failed (${describe(report)}${where}${note})`, outcome: 'error', report };
  }
  const tree = sessionLogsOnly ? `; ${SESSION_LOGS_NOTE}` : '';
  if (!changed) return { ...row, result: `up to date (nothing changed)${tree}`, outcome: 'up-to-date', report };
  return { ...row, result: `migrated${where}: ${describe(report)}${note}${tree}`, outcome: 'migrated', report };
}

/**
 * Run `paradigm migrate` across every discovered project. Without
 * `options.apply` nothing is written anywhere (home included).
 */
export async function migrateAll(options: AllOptions = {}): Promise<AllResult> {
  const home = options.homeDir ?? homeRoot();
  const applying = options.apply === true && !options.dryRun;
  const discovery = options.discovery ?? discoverProjects({ roots: options.root, home, tempDirs: options.tempDirs });
  const registry: readonly MigrationStep[] | undefined = options.registry;
  const homeSteps = stepsFor('home', registry).length;
  const result: AllResult = {
    cliVersion: CLI_VERSION,
    dryRun: !applying,
    home: { inventory: homeInventory(home), steps: homeSteps, pending: 0, result: homeSteps === 0 ? 'no home steps in this version' : '' },
    rows: [],
    skipped: discovery.skipped,
    errors: 0,
  };

  // The home is checked and reported, NEVER written from --all: `~/.paradigm` is shared by every
  // project on the machine, so its steps run only when a person asks for them by name.
  if (homeSteps > 0) {
    try {
      const report = (await migrateRoot(home, { ...options, scope: 'home', apply: false, dryRun: true, json: true, only: undefined, category: undefined })).report;
      result.home.report = report;
      result.home.pending = report.pending;
      if (report.errors > 0) result.errors++;
      const would = report.steps.filter((s) => s.status === 'would-apply').length;
      result.home.result = report.refused
        ? `skipped: ${report.refused}`
        : report.errors > 0
          ? `error: ${report.steps.filter((s) => s.status === 'error').map((s) => s.id).join(', ')} failed`
          : report.pending === 0 ? 'up to date' : `not applied from --all: ${would} pending. Run: paradigm migrate --home (a dry run), then --home --apply`;
    } catch (err) {
      result.errors++;
      result.home.result = `error: ${(err as Error).message}`;
    }
  }

  for (const project of discovery.projects) {
    try {
      const unreadable = configProblem(project.path);
      if (unreadable) {
        result.rows.push({ project: project.name, path: project.path, configVersion: 'unknown', migratedWith: null, pending: 0, outcome: 'skipped', result: `skipped: ${unreadable}` });
        continue;
      }
      if (applying) {
        const row = await applyOne(project, options);
        if (row.outcome === 'error') result.errors++;
        result.rows.push(row);
        continue;
      }
      const report = (await migrateRoot(project.path, { ...options, apply: false, dryRun: true, json: true })).report;
      if (report.refused) {
        result.rows.push({ project: project.name, path: project.path, configVersion: 'unknown', migratedWith: null, pending: 0, outcome: 'skipped', result: `skipped: ${report.refused}`, report });
        continue;
      }
      const git = gitState(project.path);
      const would = report.steps.filter((s) => s.status === 'would-apply').length;
      const manual = report.steps.filter((s) => s.status === 'manual').length;
      const dirty = !(git.repo && git.dirty)
        ? ''
        : git.dirtyOnlySessionLogs
          ? `; ${SESSION_LOGS_NOTE}`
          : `; dirty${git.dirtyOnlyParadigm ? ' (only .paradigm/ files)' : ''}: --apply would skip it`;
      result.rows.push({
        project: project.name,
        path: project.path,
        configVersion: report.configVersion,
        migratedWith: report.migratedWith,
        pending: report.pending,
        outcome: report.pending === 0 ? 'up-to-date' : 'would-apply',
        result: report.pending === 0 ? `up to date${dirty}` : `would apply ${would}${manual ? `, ${manual} manual` : ''}${dirty}`,
        report,
      });
    } catch (err) {
      result.errors++;
      result.rows.push({ project: project.name, path: project.path, configVersion: 'unknown', migratedWith: null, pending: 0, outcome: 'error', result: `error: ${(err as Error).message}` });
    }
  }
  return result;
}
