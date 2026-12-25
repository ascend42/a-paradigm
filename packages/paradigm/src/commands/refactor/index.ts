/**
 * paradigm refactor [scope] [depth] | status | continue | close
 *
 * The whole-project pass over a project's Paradigm layer (9.0, spec R). The
 * words are #refactor-vocabulary's; the run record, the damage numbers and
 * the work orders are #refactor-run's.
 *
 *   quick     the mechanical assessment (#assessment), printed. Reads only.
 *   (default) on a branch `paradigm/refactor-<yyyymmdd>`: the assessment, then
 *             `paradigm migrate` applied, then the assessment again; writes
 *             `.paradigm/refactor/report.md`, `report.json` and `run.json`
 *             (a folder that ignores itself in git), then closes.
 *   deep      the default, then hands out work orders for the team stage and,
 *             after `continue`, the work stage. This command calls no model:
 *             the session's coordinator launches the agents it names, and
 *             `continue` reads the receipts they returned.
 *   status    the change against the first statement. Reads only.
 *   continue  resumes at the recorded stage.
 *   close     the closing statement, and ONE lore entry in the home chosen at
 *             the start (`--private` or `--public`; asked once at a terminal;
 *             private when there is none).
 *   home      `paradigm migrate --home`: a dry run unless `--apply`.
 *
 * Never: commits, pushes, merges, deletes a test, rewrites a description,
 * changes source, or works on the default branch. It refuses a tree with
 * uncommitted tracked changes unless `--allow-dirty`, a `.paradigm` that is a
 * symbolic link, and a config that does not read.
 *
 * Symbol: #refactor-command
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  buildAssessment,
  formatAssessment,
  REFACTOR_DEFINITION,
  type AssessmentGiven,
  type AssessmentHookRow,
  type AssessmentScope,
} from '../../../../paradigm-mcp/src/utils/assessment.js';
import { dim, error as fail, json as jsonOut, out } from '../../utils/cli-output.js';
import { parseRefactorWords, vocabularyHelp, type RefactorFlags, type RefactorScope } from './vocabulary.js';
import {
  REPORT_JSON,
  REPORT_MD,
  RUN_FILE,
  WORK_ITEMS_MAX,
  archiveRun,
  archivedRuns,
  damageChange,
  damageNumbers,
  matchReceipts,
  ORDER_TOKEN,
  newRunId,
  readRun,
  refactorBranchName,
  statementLines,
  teamOrders,
  workOrders,
  writeRefactorFile,
  writeRun,
  type ReceiptSeen,
  type RefactorRun,
  type StageHandout,
  type WorkOrder,
} from './run.js';
import { CLI_VERSION } from '../migrate/detector.js';
import { countHomePending, migrateRoot } from '../migrate/runner.js';
import { configProblem } from '../migrate/all.js';
import { createBranch, gitState, isSessionWritten, porcelain, restoreBranch } from '../migrate/git.js';
import { paradigmDirProblem } from '../migrate/safe-fs.js';
import type { StoredWorklistItem } from '../migrate/types.js';
import { readLearningRows } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { readLoreHome, type LoreHome } from '../../../../paradigm-mcp/src/utils/lore-home.js';
import { listProjectFiles } from '../../../../paradigm-mcp/src/utils/project-files.js';
import { computeWorkMap } from '../../../../paradigm-mcp/src/utils/work-map-store.js';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { mediumOfFile } from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import type { Assessment } from '../../../../paradigm-mcp/src/utils/assessment.js';
import { gitEnv, gitRead } from '../../../../paradigm-mcp/src/utils/safe-git.js';
import { isManagedIgnore } from '../../core/session-markers-gitignore.js';

export interface RefactorCommandOptions extends RefactorFlags {
  json?: boolean;
  /** The git ref the branch's changed files are taken against (default `main`). */
  base?: string;
  root?: string;
  /** Run on a tree with uncommitted tracked changes. */
  allowDirty?: boolean;
  /** Record the closing lore entry in the user home (never in the repository). */
  private?: boolean;
  /** Record the closing lore entry in the repository. */
  public?: boolean;
  /** `--no-team`: deep without the team and work stages (the default depth). */
  team?: boolean;
  /** The item bound of the work stage (at most 30). */
  items?: string | number;
  /** Scope `home`: apply the home steps (a dry run without it). */
  apply?: boolean;
  /** `continue`: move on without the receipts still missing. */
  skipMissing?: boolean;
  /** The CLI's commander program, so scope `docs` can run `paradigm docs check` (#docs-check). */
  program?: import('commander').Command;
}

const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

/**
 * The files this branch changed against `base`: committed on the branch, and tracked files whose bytes differ from HEAD.
 * Untracked files are not counted, and neither are the session-written logs under .paradigm/. Read-only: git is told not to take its optional locks and not to refresh
 * the index for `diff`, so `.git/index` is not rewritten. Without the
 * refresh `git diff` also names a file whose stat data is stale and whose
 * bytes are the same, so each named file's bytes are hashed and held against
 * the base's blob; only real differences are returned.
 */
export function changedAgainst(rootDir: string, base: string): NonNullable<AssessmentGiven['changed']> {
  if (!REF_RE.test(base) || base.includes('..')) return { base: base.slice(0, 40), error: 'the base is not a plain ref name' };
  const run = (cwd: string, args: string[], input?: string): string =>
    // Every call here is read-only (rev-parse, diff, ls-tree, hash-object): #safe-git's flags and environment.
    gitRead(args, {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
      env: gitEnv(),
      maxBuffer: 64 * 1024 * 1024,
      ...(input === undefined ? {} : { input }),
    });
  try {
    run(rootDir, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  } catch {
    return { base, error: `git has no ref \`${base}\` here (or this is not a git repository)` };
  }
  try {
    const top = fs.realpathSync(run(rootDir, ['rev-parse', '--show-toplevel']).trim());
    const prefix = path.relative(top, fs.realpathSync(rootDir)).split(path.sep).join('/');
    // What the branch changed in its COMMITS (from the merge base to HEAD), and the TRACKED files whose bytes now differ
    // from HEAD's (staged or not). Untracked files are not counted (9.0.1): a file git does not track is not a change
    // the branch has made yet, and a session's untracked files under .paradigm/ were 11 of the 11 in the old count.
    const committed = run(top, ['-c', 'diff.autoRefreshIndex=false', 'diff', '--name-only', '-z', `${base}...HEAD`, '--']).split('\0').filter(Boolean);
    const edited = run(top, ['-c', 'diff.autoRefreshIndex=false', 'diff', '--name-only', '-z', 'HEAD', '--']).split('\0').filter(Boolean);

    // HEAD's blob for each edited path, and the hash of the bytes now on disk.
    const headSha = new Map<string, string>();
    for (let at = 0; at < edited.length; at += 200) {
      for (const row of run(top, ['ls-tree', '-r', '-z', 'HEAD', '--', ...edited.slice(at, at + 200)]).split('\0')) {
        const tab = row.indexOf('\t');
        if (tab > 0) headSha.set(row.slice(tab + 1), row.slice(0, tab).split(' ')[2] ?? '');
      }
    }
    const onDisk = edited.filter((f) => {
      if (f.includes('\n')) return false;
      try { return fs.lstatSync(path.join(top, f)).isFile(); } catch { return false; }
    });
    const nowSha = new Map<string, string>();
    if (onDisk.length > 0) {
      const hashes = run(top, ['hash-object', '--stdin-paths'], `${onDisk.join('\n')}\n`).split('\n');
      onDisk.forEach((f, i) => nowSha.set(f, hashes[i] ?? ''));
    }
    const editedChanged = edited.filter((f) => !nowSha.get(f) || nowSha.get(f) !== headSha.get(f));

    // Paradigm's own session and generated state (#session-markers-gitignore) is left out, wherever its .paradigm/ folder is.
    const files = new Set<string>();
    for (const f of [...new Set([...committed, ...editedChanged])]) {
      // Session-written logs (events, lore, hook timings: migrate/git.ts isSessionWritten) are not the branch's changes.
      if (isSessionWritten(f)) continue;
      let rel: string | null = null;
      if (!prefix) rel = f;
      else if (f.startsWith(`${prefix}/`)) rel = f.slice(prefix.length + 1);
      if (rel === null) continue;
      const managed = /(?:^|\/)\.paradigm\/(.+)$/.exec(rel);
      if (managed && isManagedIgnore(managed[1]!)) continue;
      files.add(rel);
    }
    return { base, files: [...files].sort() };
  } catch (e) {
    return { base, error: `git could not list the changed files (${(e as Error).message.split('\n')[0].slice(0, 120)})` };
  }
}

/** Hook state as `paradigm doctor` derives it: installed or not, entries that predate the current channels, and the last timings. */
export async function hookStateRows(rootDir: string): Promise<AssessmentHookRow[]> {
  const rows: AssessmentHookRow[] = [];
  const { pluginProvidesHooks } = await import('../doctor/hook-health.js');
  const plugin = pluginProvidesHooks(rootDir, os.homedir());
  const installed = fs.existsSync(path.join(rootDir, '.claude', 'hooks.json'))
    ? 'installed in this project (.claude/hooks.json)'
    : fs.existsSync(path.join(rootDir, 'plugins', 'paradigm', 'hooks.json'))
      ? 'the plugin in this repository provides them'
      : plugin
        ? `the Paradigm plugin provides them (installed and enabled${plugin.version ? `, ${plugin.version}` : ''})`
        : 'not installed in this project (no enabled Paradigm plugin was found)';
  rows.push({ name: 'Claude Code hooks', status: installed.startsWith('not') ? 'missing' : 'ok', message: installed });
  try {
    const { claudeHookMigrationState } = await import('../hooks/index.js');
    const stale = claudeHookMigrationState(rootDir) as unknown as Record<string, boolean>;
    const flags = Object.keys(stale).filter((k) => stale[k] === true).sort();
    if (flags.length > 0) rows.push({ name: 'Claude Code hooks (project entries)', status: 'warn', message: `${flags.length} out of date: ${flags.join(', ')} (\`paradigm doctor\` words each)` });
  } catch {
    // advisory
  }
  try {
    const { hookRingDir, hookTimingChecks, readHookRing, summarizeHookRing } = await import('../doctor/hook-health.js');
    const ring = path.join(hookRingDir(rootDir), 'hook-timings.jsonl');
    const stats = summarizeHookRing(readHookRing(ring), Date.now());
    if (stats.length === 0) rows.push({ name: 'Hook timings', status: 'info', message: 'not run: no hook timing record on this machine for this project' });
    else {
      const checks = hookTimingChecks(stats, ring, os.homedir());
      const warned = checks.filter((c) => c.status !== 'ok');
      const killed = stats.reduce((n, s) => n + s.killed, 0);
      rows.push({ name: 'Hook timings', status: warned.length > 0 ? 'warn' : 'ok', message: `${stats.length} hooks recorded, ${stats.reduce((n, s) => n + s.runs, 0)} runs, ${killed} killed at a timeout, ${warned.length} over their budget or killed` });
    }
  } catch {
    // advisory
  }
  return rows;
}


// ─── Shared pieces ──────────────────────────────────────────────────

const fmt = (n: number): string => n.toLocaleString('en-US');

function refuse(message: string, options: RefactorCommandOptions, hint?: string): void {
  process.exitCode = 1;
  if (options.json) {
    jsonOut({ refused: message, written: false, ...(hint ? { next: [hint] } : {}) });
    return;
  }
  out(REFACTOR_DEFINITION);
  fail(`${message} Nothing was written.`);
  if (hint) dim(hint);
}

function toAssessmentScope(asked: RefactorScope): AssessmentScope {
  if (asked.kind === 'path' || asked.kind === 'symbol') return asked;
  if (asked.kind === 'home') throw new Error('the home is not assessed as a project');
  return { kind: asked.kind };
}

function scopeOfRun(run: RefactorRun): AssessmentScope {
  if (run.scope.kind === 'path') return { kind: 'path', path: run.scope.value ?? '' };
  if (run.scope.kind === 'symbol') return { kind: 'symbol', symbol: run.scope.value ?? '' };
  return { kind: run.scope.kind as 'project' | 'ledger' | 'tests' | 'docs' | 'agents' };
}

/**
 * The mechanical assessment of a scope, with the hook and branch state a
 * project or tests scope reports. Read-only. `fresh` builds the map in memory
 * from the tree as it is now instead of reading `.paradigm/map.json`: a
 * statement that is compared with an earlier one must not come from a map
 * built before the files changed.
 */
async function assess(root: string, scope: AssessmentScope, base: string | undefined, fresh = true): Promise<Assessment> {
  const given: AssessmentGiven = {};
  if (fresh) {
    given.aggregation = await aggregateFromDirectory(root);
    given.map = computeWorkMap({ rootDir: root, aggregation: given.aggregation });
  }
  if (scope.kind === 'project' || scope.kind === 'tests') {
    given.hooks = { rows: await hookStateRows(root) };
    given.changed = changedAgainst(root, base ?? 'main');
  }
  return buildAssessment(root, scope, given);
}

/** The judging roles this project has something for. The architect is always asked. */
function rolesPresent(root: string, a: Assessment): string[] {
  const roles: string[] = [];
  let files: readonly string[] = [];
  try { files = listProjectFiles(root).files; } catch { /* no list: the roles below that need it are left out */ }
  if ((a.obligations?.gates.total ?? 0) > 0 || (a.waysIn?.refusalsNoGate ?? 0) > 0 || fs.existsSync(path.join(root, 'portal.yaml'))) roles.push('security');
  if ((a.tags?.testFiles ?? 0) > 0) roles.push('tester');
  if (files.some((f) => mediumOfFile(f) === 'rendered')) roles.push('designer');
  if (files.some((f) => /\.mdx?$/i.test(f) && !f.startsWith('.paradigm/') && !f.includes('/.paradigm/'))) roles.push('reviewer');
  return roles;
}

/** Parsed receipts returned since `at`, one per agent run (the last return of a run). Read-only. */
function receiptsSince(root: string, at: string): ReceiptSeen[] {
  interface Row { timestamp?: unknown; run?: unknown; agent_type?: unknown; receipt?: { state?: unknown; order?: unknown; items?: Record<string, unknown> } }
  let rows: Row[] = [];
  try { rows = readLearningRows<Row>('agent-runs', root); } catch { return []; }
  const byRun = new Map<string, ReceiptSeen>();
  for (const r of rows) {
    if (typeof r.run !== 'string' || typeof r.timestamp !== 'string' || r.timestamp < at || r.receipt?.state !== 'parsed') continue;
    const it = r.receipt.items ?? {};
    const n = (k: string): number => (typeof it[k] === 'number' ? (it[k] as number) : 0);
    const role = String(r.agent_type ?? '').replace(/^paradigm:/, '');
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(role)) continue;
    const order = typeof r.receipt.order === 'string' && /^ro-[0-9a-f]{8}$/.test(r.receipt.order) ? r.receipt.order : undefined;
    byRun.set(r.run, { run: r.run, role, timestamp: r.timestamp, items: n('done') + n('na') + n('notdone'), ...(order ? { order } : {}) });
  }
  return [...byRun.values()];
}

/** Where the closing lore entry goes: the flag, else the project's `refactor.findings_home`, else asked once at a terminal, else private. */
async function chooseLoreHome(root: string, options: RefactorCommandOptions): Promise<LoreHome> {
  if (options.private) return 'private';
  if (options.public) return 'repo';
  try {
    const yaml = await import('js-yaml');
    const config = yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'config.yaml'), 'utf8')) as { refactor?: { findings_home?: unknown } } | null;
    const configured = readLoreHome(config?.refactor?.findings_home);
    if (configured) return configured;
  } catch { /* no config value */ }
  if (process.stdin.isTTY === true && process.stdout.isTTY === true && !options.json) {
    const prompts = (await import('prompts')).default;
    const { home } = await prompts({
      type: 'select',
      name: 'home',
      message: 'Where should the closing lore entry go? It states what was found, weaknesses included.',
      choices: [
        { title: 'private: your user home, never in the repository', value: 'private' },
        { title: 'public: .paradigm/lore/ in this repository', value: 'repo' },
      ],
      initial: 0,
    });
    return home === 'repo' ? 'repo' : 'private';
  }
  return 'private';
}

function printOrders(title: string, orders: readonly WorkOrder[]): void {
  out('');
  out(`${title}  (${orders.length} launch${orders.length === 1 ? '' : 'es'}; this command starts no agent and calls no model)`);
  for (const o of orders) {
    out(`${o.id}  ${o.agent}  ${o.items.length} item${o.items.length === 1 ? '' : 's'}`);
    out(`  prompt: ${o.prompt}`);
    for (const i of o.items) out(`  - [${i.kind}] ${i.target}${i.file && i.file !== i.target ? `  (${i.file})` : ''}`);
    if (o.files.length > 0) out(`  files: ${o.files.slice(0, 12).join(', ')}${o.files.length > 12 ? `, and ${o.files.length - 12} more` : ''}`);
    if (o.obligations.length > 0) out(`  obligations: ${o.obligations.join(', ')}`);
  }
}

async function inDir<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const before = process.cwd();
  const exitBefore = process.exitCode;
  if (path.resolve(before) !== path.resolve(dir)) process.chdir(dir);
  try {
    return await fn();
  } finally {
    process.exitCode = exitBefore;
    if (process.cwd() !== before) process.chdir(before);
  }
}

interface Emit {
  options: RefactorCommandOptions;
  run: RefactorRun;
  statement: string[];
  team?: WorkOrder[];
  work?: WorkOrder[];
  next: string[];
  lore?: { id: string; home: LoreHome } | null;
}

function emit(e: Emit): void {
  if (e.options.json) {
    jsonOut({
      run: e.run.id, stage: e.run.stage, scope: e.run.scope, depth: e.run.depth, branch: e.run.git.branch,
      statement: e.statement,
      ...(e.team ? { team: e.team } : {}),
      ...(e.work ? { work: e.work } : {}),
      ...(e.lore !== undefined ? { lore: e.lore } : {}),
      report: [REPORT_MD, REPORT_JSON],
      next: e.next,
    });
    return;
  }
  out(REFACTOR_DEFINITION);
  out('');
  for (const l of e.statement) out(l);
  if (e.team) printOrders('TEAM', e.team);
  if (e.work) printOrders('WORK', e.work);
}

/** The worklist as `paradigm migrate --worklist` reads it (stored items that still need doing, plus the derived ones). Read-only. */
async function readWorklist(root: string): Promise<StoredWorklistItem[]> {
  return (await migrateRoot(root, { status: true, apply: false, json: true })).worklist;
}

function writeReport(root: string, run: RefactorRun, a: Assessment, worklist: readonly StoredWorklistItem[], statement: readonly string[]): void {
  const byKind = new Map<string, StoredWorklistItem[]>();
  for (const w of worklist) byKind.set(w.kind, [...(byKind.get(w.kind) ?? []), w]);
  const md: string[] = [
    `# paradigm refactor ${run.scope.label} (${run.depth})`,
    '',
    'Generated by `paradigm refactor`. This folder ignores itself in git: the report lists weaknesses and is not committed.',
    '',
    '```',
    ...statement,
    '```',
    '',
    '## The assessment in full',
    '',
    '```',
    ...formatAssessment(a).filter((l) => !l.startsWith('A DEFAULT RUN WOULD') && !l.startsWith('- run `paradigm migrate`') && !l.startsWith('- write the report') && !l.startsWith('- list the ')),
    '```',
    '',
    `## Worklist (${fmt(worklist.length)})`,
    '',
  ];
  for (const [kind, list] of [...byKind.entries()].sort(([x], [y]) => (x < y ? -1 : 1))) {
    md.push(`### ${kind} (${fmt(list.length)})`, '');
    for (const w of list.slice(0, 200)) md.push(`- \`${w.target}\`${w.role ? ` (${w.role})` : ''}: ${w.why}`);
    if (list.length > 200) md.push(`- and ${fmt(list.length - 200)} more: \`paradigm migrate --worklist --json\``);
    md.push('');
  }
  writeRefactorFile(root, REPORT_MD, `${md.join('\n')}\n`);
  writeRefactorFile(root, REPORT_JSON, `${JSON.stringify({ run: { ...run, first: run.first }, assessment: a, worklist }, null, 2)}\n`);
}

/** The run's branch must be the one checked out: a run is never continued or closed from another branch. */
function branchProblem(root: string, run: RefactorRun): string | null {
  if (!run.git.repo || !run.git.branch) return null;
  const now = gitState(root);
  if (now.branch === run.git.branch) return null;
  return `This run is on branch ${run.git.branch} and ${now.branch ? `${now.branch} is checked out` : 'no branch is checked out'}. Check out ${run.git.branch} and run the command again, or delete ${RUN_FILE} to abandon the run.`;
}

// ─── Close ──────────────────────────────────────────────────────────

interface CloseExtra {
  /** The tree as git saw it right after the branch was made, when this process made it. */
  treeAtBranch?: string;
  original?: ReturnType<typeof gitState>;
  /** The assessment and worklist the assess stage just took (the default depth closes in the same process). */
  assessment?: Assessment;
  worklist?: StoredWorklistItem[];
}

async function closeRun(root: string, run: RefactorRun, options: RefactorCommandOptions, extra: CloseExtra = {}): Promise<void> {
  // Agents may have changed `.purpose` files and tags since the map was built: rebuild it, then take the final statement.
  if (run.stages.work || run.stages.team) {
    try {
      const { reindexCommand } = await import('../reindex/index.js');
      await inDir(root, () => muted(() => reindexCommand(root, { quiet: true })));
    } catch { /* the assessment builds the map in memory when the file is stale or absent */ }
  }
  let a: Assessment;
  try {
    a = extra.assessment ?? (await assess(root, scopeOfRun(run), options.base));
  } catch (e) {
    return refuse((e as Error).message, options);
  }
  const worklist = extra.worklist ?? (await readWorklist(root));
  const damage = damageNumbers(a);
  const byKind: Record<string, number> = {};
  for (const w of worklist) byKind[w.kind] = (byKind[w.kind] ?? 0) + 1;

  // ONE lore entry, in the home chosen at the start.
  let lore: { id: string; home: LoreHome } | null = null;
  const draft = statementLines({ run, assessment: a, worklistTotal: worklist.length, next: [] });
  try {
    const { recordLore, resolveAuthor } = await import('../../core/lore/index.js');
    const m = run.stages.migrate;
    const entry = {
      id: '',
      type: 'milestone' as const,
      timestamp: new Date().toISOString(),
      author: resolveAuthor(),
      title: `paradigm refactor ${run.scope.label} (${run.depth})`,
      summary: `Paradigm ${CLI_VERSION}: ${m ? `${m.applied} migration step${m.applied === 1 ? '' : 's'} applied, ${m.filesChanged.length} file${m.filesChanged.length === 1 ? '' : 's'} changed` : 'no migration stage'}; the ${run.scope.label} scope assessed before and after; ${worklist.length} worklist item${worklist.length === 1 ? '' : 's'} left.`,
      symbols_touched: [] as string[],
      tags: ['paradigm-refactor', run.depth],
      body: [
        ...draft,
        '',
        'DAMAGE AS NUMBERS  (before this run | after)',
        ...Object.keys(damage).map((k) => `${k.padEnd(30)} ${k in run.before.damage ? fmt(run.before.damage[k]) : '-'} | ${fmt(damage[k])}`),
        '',
        `LEFT ON THE WORKLIST  ${fmt(worklist.length)}${worklist.length ? `: ${Object.entries(byKind).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, n]) => `${k} ${fmt(n)}`).join(', ')}` : ''}`,
      ].join('\n'),
      meta: { refactor: { run: run.id, scope: run.scope.label, depth: run.depth, damage_before: run.before.damage, damage_after: damage, worklist_left: worklist.length, worklist_by_kind: byKind } },
    };
    await recordLore(root, entry, { home: run.loreHome });
    lore = { id: entry.id, home: run.loreHome };
  } catch (e) {
    lore = null;
    if (!options.json) fail(`The lore entry was not recorded: ${(e as Error).message.split('\n')[0].slice(0, 160)}`);
  }

  run.stages.close = { at: new Date().toISOString(), damage, worklist: worklist.length, lore };
  run.stage = 'closed';

  // Nothing tracked or untracked changed: the branch this process made holds nothing, so go back.
  if (extra.treeAtBranch !== undefined && extra.original && run.git.created && run.git.branch && porcelain(root) === extra.treeAtBranch) {
    restoreBranch(root, extra.original, run.git.branch);
    if (gitState(root).branch !== run.git.branch) {
      run.git.branch = null;
      run.git.created = false;
    }
  }

  const next: string[] = [];
  if (run.git.branch) next.push(`Review what changed on ${run.git.branch} (git status, git diff), commit it and merge it yourself. Nothing was committed, pushed or merged.`);
  else if (run.git.repo) next.push('Nothing in the repository changed, so no branch was kept.');
  else next.push('This folder is not a git repository: the backup folder is the way back.');
  next.push(`The full lists: ${REPORT_MD} (the folder ignores itself in git).`);
  if (lore) next.push(lore.home === 'private' ? `The lore entry ${lore.id} is in your user home (private). It is not in the repository.` : `The lore entry ${lore.id} is in .paradigm/lore/ on ${run.git.branch ?? 'the current branch'}: it is public once committed and pushed.`);
  if (worklist.length > 0) next.push(run.depth === 'deep' ? 'What is left needs a person or another pass: paradigm migrate --worklist' : 'To have agents work the list down: paradigm refactor deep. To take a batch yourself: paradigm migrate --worklist --next 5');
  const homePending = await countHomePending().catch(() => 0);
  if (homePending > 0) next.push(`${homePending} home step${homePending === 1 ? '' : 's'} pending for ~/.paradigm (never run from a project): paradigm refactor home`);

  const statement = statementLines({ run, assessment: a, worklistTotal: worklist.length, next });
  writeReport(root, run, a, worklist, statement);
  writeRun(root, run);
  archiveRun(root, run);
  emit({ options, run, statement, next, lore });
}

/** Run `fn` with stdout and stderr silenced: the commands a stage calls print for a terminal, and --json must be one document. */
async function muted<T>(fn: () => Promise<T>): Promise<T> {
  const o = process.stdout.write;
  const e = process.stderr.write;
  const { log, info, warn, error } = console;
  process.stdout.write = (() => true) as typeof process.stdout.write;
  process.stderr.write = (() => true) as typeof process.stderr.write;
  console.log = console.info = console.warn = console.error = () => undefined;
  try {
    return await fn();
  } finally {
    process.stdout.write = o;
    process.stderr.write = e;
    Object.assign(console, { log, info, warn, error });
  }
}

// ─── Stages ─────────────────────────────────────────────────────────

/** Stages migrate and assess: apply the migration, prove a second run changes nothing, assess again, write the report. */
async function migrateAndAssess(root: string, run: RefactorRun, options: RefactorCommandOptions): Promise<{ assessment: Assessment; worklist: StoredWorklistItem[] } | null> {
  run.stage = 'migrate';
  writeRun(root, run);
  const applied = (await migrateRoot(root, { apply: true, dryRun: false, json: true })).report;
  if (applied.refused) {
    refuse(`The migrate stage refused: ${applied.refused}.`, options);
    return null;
  }
  const second = await migrateRoot(root, { dryRun: true, apply: false, json: true });
  run.stages.migrate = {
    at: new Date().toISOString(),
    applied: applied.steps.filter((s) => s.status === 'applied').length,
    steps: applied.steps.map((s) => ({ id: s.id, status: s.status, message: s.message })),
    filesChanged: applied.filesChanged,
    backups: applied.backups,
    errors: applied.errors,
    second: { pending: second.report.steps.filter((s) => s.status === 'would-apply').length, filesWouldChange: second.report.filesChanged.length },
  };
  run.stage = 'assess';
  writeRun(root, run);
  let a: Assessment;
  try {
    a = await assess(root, scopeOfRun(run), options.base);
  } catch (e) {
    refuse(`The assessment after the migrate stage failed: ${(e as Error).message}`, options, 'The migration was applied; run `paradigm refactor continue` once the cause is fixed.');
    return null;
  }
  const byKind: Record<string, number> = {};
  for (const w of second.worklist) byKind[w.kind] = (byKind[w.kind] ?? 0) + 1;
  run.stages.assess = { at: new Date().toISOString(), damage: damageNumbers(a), worklist: { total: second.worklist.length, byKind } };
  writeRun(root, run);
  return { assessment: a, worklist: second.worklist };
}

async function handOutTeam(root: string, run: RefactorRun, a: Assessment, worklist: StoredWorklistItem[], options: RefactorCommandOptions): Promise<void> {
  const orders = teamOrders({ assessment: a, worklist, rolesPresent: rolesPresent(root, a) });
  run.stages.team = { at: new Date().toISOString(), orders, received: {}, judgments: 0 };
  run.stage = 'team';
  const next = [
    `Your session must now start these ${orders.length} agent${orders.length === 1 ? '' : 's'}, in this order, each with its prompt line (the launch hook attaches the brief), and wait for each to return its receipt. This command started none of them.`,
    'Then run: paradigm refactor continue   (it reads the receipts and hands out the work stage)',
    'To stop here instead: paradigm refactor close',
  ];
  const statement = statementLines({ run, assessment: a, worklistTotal: worklist.length, next });
  writeReport(root, run, a, worklist, statement);
  writeRun(root, run);
  emit({ options, run, statement, team: orders, next });
}

async function handOutWork(root: string, run: RefactorRun, a: Assessment, worklist: StoredWorklistItem[], options: RefactorCommandOptions): Promise<boolean> {
  const { orders, left } = workOrders({ assessment: a, worklist, rolesPresent: [], items: run.items });
  if (orders.length === 0) return false;
  run.stages.work = { at: new Date().toISOString(), orders, received: {}, judgments: 0 };
  run.stage = 'work';
  const leftText = Object.entries(left).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, n]) => `${k} ${fmt(n)}`).join(', ');
  const next = [
    `Your session must now start these ${orders.length} agent${orders.length === 1 ? '' : 's'}, in this order, each with its prompt line, on branch ${run.git.branch ?? '(no branch: not a git repository)'}, and wait for each receipt. This command started none of them.`,
    'Then run: paradigm refactor continue   (it reads the receipts, assesses again and closes)',
    ...(leftText ? [`Not handed out (for a person, or over the item bound): ${leftText}`] : []),
  ];
  const statement = statementLines({ run, assessment: a, worklistTotal: worklist.length, next });
  writeRun(root, run);
  emit({ options, run, statement, work: orders, next });
  return true;
}

/** Count the receipts for a handed-out stage. Returns the orders still waiting. */
function settle(root: string, handout: StageHandout): WorkOrder[] {
  const m = matchReceipts(handout, receiptsSince(root, handout.at));
  handout.received = m.received;
  handout.judgments = m.judgments;
  return m.waiting;
}

function waitingMessage(run: RefactorRun, stage: 'team' | 'work', waiting: readonly WorkOrder[], options: RefactorCommandOptions): void {
  const next = [
    `No parsed receipt yet from: ${waiting.map((o) => `${o.id} (${o.agent})`).join(', ')}.`,
    `Start ${waiting.length === 1 ? 'that agent' : 'those agents'} with the prompt line${waiting.length === 1 ? '' : 's'} below and run \`paradigm refactor continue\` again when ${waiting.length === 1 ? 'it has' : 'they have'} returned.`,
    'To move on without them: paradigm refactor continue --skip-missing',
  ];
  if (options.json) {
    jsonOut({ run: run.id, stage: run.stage, waiting: waiting.map((o) => o.id), [stage]: waiting, next });
    return;
  }
  out(REFACTOR_DEFINITION);
  out('');
  out(`paradigm refactor continue: the ${stage} stage is waiting for ${waiting.length} receipt${waiting.length === 1 ? '' : 's'}.`);
  for (const n of next) out(`- ${n}`);
  printOrders(stage === 'team' ? 'TEAM (still to run)' : 'WORK (still to run)', waiting);
}

/**
 * Orders a build before 9.0's review handed out carry no id of their own, and a
 * receipt is matched to an order by that id alone (matchReceipts), so no receipt
 * can ever answer them. Waiting would never end: say so, exit non-zero, and give
 * the way out. `--skip-missing` still moves on without them.
 */
function unanswerable(waiting: readonly WorkOrder[]): WorkOrder[] {
  return waiting.filter((o) => !ORDER_TOKEN.test(o.token ?? ''));
}

function unanswerableMessage(run: RefactorRun, stage: 'team' | 'work', stale: readonly WorkOrder[], options: RefactorCommandOptions): void {
  const again = `paradigm refactor close && paradigm refactor ${run.scope.label} ${run.depth}`;
  const message = `The ${stage} stage of run ${run.id} was handed out by an earlier build, before an order carried its own id: ${stale.map((o) => `${o.id} (${o.agent})`).join(', ')}. A receipt is matched to an order by that id, so no receipt can answer ${stale.length === 1 ? 'it' : 'them'} and waiting will never end.`;
  const next = [`Start the run again: ${again}`, 'Or move on without them: paradigm refactor continue --skip-missing'];
  process.exitCode = 1;
  if (options.json) {
    jsonOut({ run: run.id, stage: run.stage, refused: message, unanswerable: stale.map((o) => o.id), next });
    return;
  }
  out(REFACTOR_DEFINITION);
  fail(message);
  for (const n of next) dim(n);
}

async function continueRun(root: string, run: RefactorRun, options: RefactorCommandOptions): Promise<void> {
  const wrong = branchProblem(root, run);
  if (wrong) return refuse(wrong, options);
  if (run.stage === 'closed') {
    if (options.json) return jsonOut({ run: run.id, stage: 'closed', next: ['Nothing to continue. Start a new run: paradigm refactor'] });
    out(`The last run (${run.id}) is closed. Nothing to continue. Start a new one: paradigm refactor`);
    return;
  }
  if (run.stage === 'migrate' || run.stage === 'assess') {
    const done = await migrateAndAssess(root, run, options);
    if (!done) return;
    if (run.depth === 'deep') return handOutTeam(root, run, done.assessment, done.worklist, options);
    return closeRun(root, run, options, done);
  }
  if (run.stage === 'team' && run.stages.team) {
    const waiting = settle(root, run.stages.team);
    writeRun(root, run);
    if (!options.skipMissing && unanswerable(waiting).length > 0) return unanswerableMessage(run, 'team', unanswerable(waiting), options);
    if (waiting.length > 0 && !options.skipMissing) return waitingMessage(run, 'team', waiting, options);
    if (waiting.length > 0) run.stages.team.movedOnWithout = waiting.map((o) => o.id);
    let a: Assessment;
    try { a = await assess(root, scopeOfRun(run), options.base); } catch (e) { return refuse((e as Error).message, options); }
    if (await handOutWork(root, run, a, await readWorklist(root), options)) return;
    return closeRun(root, run, options);
  }
  if (run.stage === 'work' && run.stages.work) {
    const waiting = settle(root, run.stages.work);
    writeRun(root, run);
    if (!options.skipMissing && unanswerable(waiting).length > 0) return unanswerableMessage(run, 'work', unanswerable(waiting), options);
    if (waiting.length > 0 && !options.skipMissing) return waitingMessage(run, 'work', waiting, options);
    if (waiting.length > 0) run.stages.work.movedOnWithout = waiting.map((o) => o.id);
  }
  return closeRun(root, run, options);
}

// ─── Status ─────────────────────────────────────────────────────────

async function statusMode(root: string, options: RefactorCommandOptions): Promise<void> {
  const run = readRun(root);
  if (!run) {
    if (options.json) return jsonOut({ run: null, next: ['paradigm refactor quick (reads only)', 'paradigm refactor (migrates on a branch, assesses, writes the report)'] });
    out(REFACTOR_DEFINITION);
    out('');
    out('No refactor run is recorded in this project.');
    dim('A first look that writes nothing: paradigm refactor quick');
    dim('The whole pass, on a branch: paradigm refactor');
    return;
  }
  let a: Assessment;
  try {
    a = await assess(root, scopeOfRun(run), options.base);
  } catch (e) {
    return refuse((e as Error).message, options);
  }
  const now = damageNumbers(a);
  const change = damageChange(run.first.damage, now);
  const team = run.stages.team;
  const work = run.stages.work;
  const waiting = run.stage === 'team' && team ? matchReceipts(team, receiptsSince(root, team.at)).waiting : run.stage === 'work' && work ? matchReceipts(work, receiptsSince(root, work.at)).waiting : [];
  const next: string[] =
    run.stage === 'closed' ? ['The run is closed. A new one: paradigm refactor']
      : run.stage === 'team' || run.stage === 'work'
        ? unanswerable(waiting).length > 0
          ? [`This stage was handed out before an order carried its own id, so no receipt can answer ${unanswerable(waiting).map((o) => o.id).join(', ')}: waiting will never end. Start the run again: paradigm refactor close && paradigm refactor ${run.scope.label} ${run.depth}`]
          : [waiting.length > 0 ? `Waiting for ${waiting.length} receipt${waiting.length === 1 ? '' : 's'}: ${waiting.map((o) => `${o.id} (${o.agent})`).join(', ')}. Start them, then: paradigm refactor continue` : 'Every receipt is in: paradigm refactor continue']
        : ['paradigm refactor continue'];
  if (options.json) {
    return jsonOut({ run: run.id, stage: run.stage, scope: run.scope, depth: run.depth, branch: run.git.branch, started: run.started, first: run.first, now, change, worklist: a.worklist, waiting: waiting.map((o) => o.id), next });
  }
  out(REFACTOR_DEFINITION);
  out('');
  out(`paradigm refactor status  ${run.scope.label} (${run.depth})  run ${run.id}  stage ${run.stage}${run.git.branch ? `  branch ${run.git.branch}` : ''}`);
  out('Read-only: nothing was written.');
  out('');
  out(`CHANGE  (the first statement, ${run.first.at.slice(0, 10)} -> now)`);
  for (const l of change.length ? change : ['no counted line changed']) out(l);
  out('');
  const items = Object.values(a.worklist).reduce((sum, n) => sum + n, 0);
  out(`WORKLIST  ${fmt(items)} derived item${items === 1 ? '' : 's'}${items ? ` (${Object.entries(a.worklist).map(([k, n]) => `${k} ${fmt(n)}`).join(', ')})` : ''}. The list: paradigm migrate --worklist`);
  const m = run.stages.migrate;
  if (m) out(`MIGRATE   ${fmt(m.applied)} step${m.applied === 1 ? '' : 's'} applied, ${fmt(m.filesChanged.length)} file${m.filesChanged.length === 1 ? '' : 's'} changed${m.errors ? `, ${m.errors} failed` : ''}`);
  if (team) out(`TEAM      ${team.orders.length} handed out, ${Object.keys(team.received).length} receipt${Object.keys(team.received).length === 1 ? '' : 's'} parsed`);
  if (work) out(`WORK      ${work.orders.length} handed out, ${Object.keys(work.received).length} receipt${Object.keys(work.received).length === 1 ? '' : 's'} parsed`);
  out('');
  out('NEXT');
  for (const n of next) out(`- ${n}`);
}

// ─── The command ────────────────────────────────────────────────────

export async function refactorCommand(words: string[] = [], options: RefactorCommandOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const flags: RefactorFlags = { quick: options.quick, plan: options.plan, deep: options.deep };
  const parsed = parseRefactorWords(words, flags, root);
  if (!parsed.ok) {
    fail(parsed.error);
    for (const line of vocabularyHelp()) dim(line);
    process.exitCode = 1;
    return;
  }

  if ('other' in parsed) {
    if (parsed.other === 'status') return statusMode(root, options);
    const run = readRun(root);
    if (!run) return refuse(`paradigm refactor ${parsed.other}: no run is recorded in this project.`, options, 'Start one: paradigm refactor');
    if (parsed.other === 'continue') return continueRun(root, run, options);
    // close
    const wrong = branchProblem(root, run);
    if (wrong) return refuse(wrong, options);
    if (run.stage === 'closed') {
      if (options.json) return jsonOut({ run: run.id, stage: 'closed', lore: run.stages.close?.lore ?? null, next: ['Already closed: no second lore entry is written.'] });
      out(`The run ${run.id} is already closed${run.stages.close?.lore ? ` (lore entry ${run.stages.close.lore.id}, ${run.stages.close.lore.home === 'private' ? 'private' : 'in the repository'})` : ''}. No second lore entry is written.`);
      return;
    }
    for (const stage of [run.stages.team, run.stages.work]) if (stage) settle(root, stage);
    return closeRun(root, run, options);
  }

  const asked = parsed.scope;
  const label = asked.kind === 'path' ? asked.path : asked.kind === 'symbol' ? asked.symbol : asked.kind;

  // The home: `paradigm migrate --home`, by its rules. Never implied by a project scope.
  if (asked.kind === 'home') {
    if (parsed.depth === 'deep') return refuse('paradigm refactor home deep is reserved: it is named so nothing else takes it, and it is not built.', options);
    if (!options.json) {
      out(REFACTOR_DEFINITION);
      out(`Scope home is \`paradigm migrate --home\`: the steps for ~/.paradigm, ${options.apply && parsed.depth !== 'quick' ? 'applied, each file backed up first' : 'as a dry run that writes nothing'}. The home is not assessed.`);
      out('');
    }
    const { migrateCommand } = await import('../migrate/index.js');
    const apply = options.apply === true && parsed.depth !== 'quick';
    await migrateCommand({ home: true, apply, dryRun: !apply, json: options.json });
    if (!apply && !options.json) dim('  To apply: paradigm refactor home --apply   (the same as paradigm migrate --home --apply)');
    return;
  }

  const scope = toAssessmentScope(asked);

  if (parsed.depth === 'quick') {
    let assessment;
    try {
      assessment = await assess(root, scope, options.base, false);
    } catch (e) {
      fail(`${(e as Error).message} Nothing was written.`);
      process.exitCode = 1;
      return;
    }
    // Scope docs (and project): the count of `paradigm docs check`, the same function. Reads only.
    const docs = (scope.kind === 'docs' || scope.kind === 'project') && options.program
      ? (await import('../docs-check/index.js')).docsCheckSummary(root, options.program)
      : null;
    if (options.json) {
      jsonOut(docs ? { ...assessment, docsCheck: { total: docs.total, files: docs.files, filesChecked: docs.filesChecked, byKind: docs.byKind } } : assessment);
      return;
    }
    const lines = formatAssessment(assessment)
      .filter((l) => !(docs && l.startsWith('Nothing in scope `docs`')))
      .map((l) => (docs && l.startsWith('- docs and generated instructions (names') ? '- docs: hand-edited generated docs, always-loaded size, and prose that names no command, tool, hook or key' : l))
      .filter((l, i, all) => !(l === '' && all[i - 1] === ''));
    const at = lines.findIndex((l) => l.startsWith('NOT LOOKED AT') || l.startsWith('A DEFAULT RUN WOULD'));
    if (docs) lines.splice(at < 0 ? lines.length : at, 0, docs.line, '');
    for (const line of lines) out(line);
    return;
  }

  // ── The default depth and deep ──
  const depth: 'default' | 'deep' = parsed.depth === 'deep' && options.team !== false ? 'deep' : 'default';
  if (options.private && options.public) return refuse('Give --private or --public, not both.', options);
  if (!fs.existsSync(path.join(root, '.paradigm'))) return refuse('No .paradigm/ folder here: this is not a Paradigm project.', options, 'paradigm shift sets one up.');
  const link = paradigmDirProblem(root);
  if (link) return refuse(`${link.charAt(0).toUpperCase()}${link.slice(1)}.`, options);
  const unreadable = configProblem(root);
  if (unreadable) return refuse(`${unreadable}: a project whose config cannot be read is not migrated.`, options, '`paradigm doctor` names the problem.');

  // The same command again resumes an open run.
  const open = readRun(root);
  if (open && open.stage !== 'closed') return continueRun(root, open, options);

  const original = gitState(root);
  if (original.repo && original.dirty && !original.dirtyOnlySessionLogs && !options.allowDirty) {
    return refuse('This repository has uncommitted changes to tracked files.', options, 'Commit or stash them, or pass --allow-dirty. A first look that writes nothing: paradigm refactor quick');
  }

  // The first statement of this run, before anything is written. A scope that does not exist is refused here.
  let before: Assessment;
  try {
    before = await assess(root, scope, options.base);
  } catch (e) {
    return refuse((e as Error).message, options);
  }
  const loreHome = await chooseLoreHome(root, options);

  const now = new Date();
  const branch = refactorBranchName(now);
  let created = false;
  let treeAtBranch: string | undefined;
  if (original.repo && original.branch !== branch) {
    const made = createBranch(root, branch);
    if (!made.ok) return refuse(`The branch could not be made: ${made.reason.replace(/ \(merge or delete it, or pass --no-branch\)$/, '')}.`, options, `Check out ${branch} and run \`paradigm refactor continue\`, or delete that branch and run this again.`);
    created = true;
    treeAtBranch = porcelain(root);
  }

  const beforeDamage = damageNumbers(before);
  const items = Math.max(0, Math.min(WORK_ITEMS_MAX, Number.parseInt(String(options.items ?? WORK_ITEMS_MAX), 10) || 0));
  const run: RefactorRun = {
    version: 1,
    id: newRunId(now, [...(open ? [open.id] : []), ...archivedRuns(root).map((r) => r.id)]),
    scope: { kind: asked.kind, ...(asked.kind === 'path' ? { value: asked.path } : asked.kind === 'symbol' ? { value: asked.symbol } : {}), label },
    depth,
    stage: 'migrate',
    started: now.toISOString(),
    updated: now.toISOString(),
    cliVersion: CLI_VERSION,
    git: { repo: original.repo, original: original.branch ?? original.head, branch: original.repo ? branch : null, created },
    loreHome,
    first: { at: now.toISOString(), run: '', damage: beforeDamage },
    before: { at: now.toISOString(), damage: beforeDamage },
    stages: {},
    items,
    ...(open && open.stage === 'closed' ? { previous: { id: open.id, closed: open.stages.close?.at ?? open.updated } } : {}),
  };
  // The first statement ever taken here is carried from run to run, for the same scope.
  const earlier = open && open.scope.label === label ? open : archivedRuns(root).find((r) => r.scope?.label === label && r.first);
  run.first = earlier ? earlier.first : { ...run.first, run: run.id };

  const done = await migrateAndAssess(root, run, options);
  if (!done) return;
  if (depth === 'deep') return handOutTeam(root, run, done.assessment, done.worklist, options);
  return closeRun(root, run, options, { treeAtBranch, original, ...done });
}
