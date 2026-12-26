/**
 * paradigm migrate — the one call that brings a project up to the installed CLI.
 *
 *   paradigm migrate                 this project: pending steps in order, then
 *                                    the instruction files, hooks and reindex
 *   paradigm migrate --dry-run       what would change; writes nothing
 *   paradigm migrate --all           every known project (dry run; --apply applies)
 *   paradigm migrate --home          the home-scope steps (~/.paradigm; dry run; --apply applies)
 *   paradigm migrate --worklist      what is left for a person or an agent
 *   paradigm migrate --status        pending steps and worklist counts (read-only)
 *   paradigm migrate --list          every step with its status
 *
 * This file only parses the mode and prints: the work is migrateRoot
 * (runner.ts) and migrateAll (all.ts).
 */

import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import type { MigrateOptions, StepReport, StoredWorklistItem } from './types.js';
import { BACKUP_DIR, CLI_VERSION, homeRoot, loadMigrationState, stepsFor } from './detector.js';
import { paradigmDirProblem } from './safe-fs.js';
import { migrateRoot, type MigrateResult, type RunOptions } from './runner.js';
import { discoverProjects, migrateAll, type AllResult } from './all.js';
import { WIDER_PERMISSION, WIDER_PERMISSIONS_FLAG } from './wider-permissions.js';
import { createBranch, gitState, migrateBranchName, porcelain, restoreBranch } from './git.js';
import { promptBatch, unionWorklist } from './worklist.js';
import { dim, error, header, json as jsonOut, kv, out, success, warn } from '../../utils/cli-output.js';
import { behindLine } from '../../../../paradigm-mcp/src/utils/migrate-state.js';

export async function migrateCommand(given: MigrateOptions & { sync?: boolean } = {}): Promise<void> {
  // commander turns `--no-sync` into `sync: false`; callers in code pass `noSync`.
  const options: MigrateOptions = { ...given, noSync: given.noSync || given.sync === false };
  if (options.all && options.allowWiderPermissions) {
    process.exitCode = 1;
    const refused = `${WIDER_PERMISSIONS_FLAG} works on one project at a time, not with --all`;
    if (options.json) return jsonOut({ cliVersion: CLI_VERSION, refused });
    error(`Not migrated: ${refused}.`);
    return;
  }
  if (options.all) return allMode(options);

  const scope = options.home ? 'home' : 'project';
  // Without --all, `--root <dir>` names the one project to migrate (the default is the current folder).
  const root = options.home ? homeRoot() : options.root && options.root.length > 0 ? path.resolve(options.root[0]) : process.cwd();
  const run: RunOptions = { ...options, scope };

  const blocked = paradigmDirProblem(root);
  if (blocked) {
    process.exitCode = 1;
    if (options.json) jsonOut({ root, cliVersion: CLI_VERSION, refused: blocked });
    else if (!options.quiet && !options.refreshStatus) error(`Not migrated: ${blocked}.`);
    return;
  }
  // The home path is said before anything reads it: these steps touch one folder shared by every project.
  if (scope === 'home' && !options.json && !options.quiet && !options.refreshStatus) {
    out(`Home steps read and write only ${path.join(root, '.paradigm')} (backups under ${path.join(root, BACKUP_DIR)}).`);
  }

  if (scope === 'project') {
    const paradigmDir = path.join(root, '.paradigm');
    // A `.paradigm` FILE is the legacy format: the first step converts it.
    if (!fs.existsSync(paradigmDir)) {
      if (options.json) jsonOut({ error: 'not-a-paradigm-project', fix: 'paradigm shift' });
      else if (!options.quiet && !options.refreshStatus) warn('No .paradigm/ directory found. Run `paradigm shift` first.');
      return;
    }
  }

  // The SessionStart hook's cache refresh: checks only, prints nothing.
  if (options.refreshStatus) {
    await migrateRoot(root, { ...run, refreshStatus: true });
    return;
  }

  // paradigm shift: apply the automatic steps, print nothing.
  if (options.quiet) {
    await migrateRoot(root, { ...run, apply: true, dryRun: false });
    return;
  }

  if (options.worklist) return worklistMode(root, run);
  if (options.list) return listMode(root, run);

  if (options.status) {
    const result = await migrateRoot(root, { ...run, status: true, apply: false });
    if (options.json) return jsonOut(toJson(result));
    return printReport(result, options, 'status');
  }

  // Home steps are a dry run unless --apply, like --all: ~/.paradigm is shared by every project.
  const interactive = process.stdin.isTTY === true && !options.json;
  let apply = options.apply === true && !options.dryRun;

  if (!apply) {
    const preview = await migrateRoot(root, { ...run, dryRun: true, apply: false });
    const canAsk = interactive && !options.dryRun && scope === 'project';
    const autoPending = preview.report.steps.filter((s) => s.status === 'would-apply').length;
    if (!canAsk || (autoPending === 0 && preview.report.filesChanged.length === 0)) {
      if (options.json) return jsonOut(toJson(preview));
      printReport(preview, options, 'dry-run');
      if (!options.dryRun && autoPending > 0) {
        // No prompt when stdin is not a terminal, and never for the home.
        dim(scope === 'home' ? '  Dry run. Apply with: paradigm migrate --home --apply' : '  Dry run (no terminal to ask at). Apply with: paradigm migrate --apply');
        out('');
      }
      return;
    }
    if (autoPending > 0) {
      printReport(preview, options, 'dry-run');
      const prompts = (await import('prompts')).default;
      const { confirm } = await prompts({ type: 'confirm', name: 'confirm', message: `Apply ${autoPending} step(s)?`, initial: true });
      if (!confirm) {
        dim('  Nothing applied. Run with --apply to apply without asking.');
        out('');
        return;
      }
      // Asked on its own, and no is the default: yes lets Claude do more than the person approved before.
      const wider = preview.worklist.filter((i) => i.kind === WIDER_PERMISSION);
      if (wider.length > 0 && !options.allowWiderPermissions) {
        out(chalk.bold(`Permission entries that would allow more (${wider.length})`));
        for (const i of wider) dim(`  ${i.file}: ${i.target}. ${i.why.slice(i.why.indexOf('Its replacement'), i.why.indexOf(' Only the person'))}`);
        const { widen } = await prompts({ type: 'confirm', name: 'widen', message: 'Let Claude use these wider permissions here?', initial: false });
        run.allowWiderPermissions = widen === true;
      }
    }
    // Nothing pending but the version record is out of date: write it without asking.
    apply = true;
  }

  // ─── Apply ───────────────────────────────────────────────────────────
  const trial = process.env.PARADIGM_TRIAL === '1';
  const git = scope === 'project' ? gitState(root) : null;
  let refused: string | null = null;
  if (git?.repo && (trial || options.refuseDefaultBranch) && git.branch && git.branch === git.defaultBranch && !options.branch) {
    refused = `on the default branch (${git.branch}): switch to a branch first, or pass --branch to work on ${migrateBranchName(CLI_VERSION)}`;
  } else if (git?.repo && trial && git.dirty && !git.dirtyOnlySessionLogs) {
    refused = 'uncommitted changes to tracked files (PARADIGM_TRIAL=1 needs a clean tree): commit or stash them first';
  }
  if (refused) {
    process.exitCode = 1;
    if (options.json) return jsonOut({ root, cliVersion: CLI_VERSION, refused });
    error(`Not migrated: ${refused}.`);
    return;
  }

  // --branch: the paradigm/migrate-<version> branch, for one project (it is the default only under --all).
  let created: string | null = null;
  let treeBefore = '';
  if (git?.repo && options.branch === true && git.branch !== migrateBranchName(CLI_VERSION)) {
    const made = createBranch(root, migrateBranchName(CLI_VERSION));
    if (!made.ok) {
      process.exitCode = 1;
      if (options.json) return jsonOut({ root, cliVersion: CLI_VERSION, refused: made.reason });
      error(`Not migrated: ${made.reason}.`);
      return;
    }
    created = migrateBranchName(CLI_VERSION);
    treeBefore = porcelain(root);
  }

  const result = await migrateRoot(root, { ...run, apply: true, dryRun: false });
  if (created && git && porcelain(root) === treeBefore) {
    restoreBranch(root, git, created);
    created = null;
  }
  if (result.report.errors > 0) process.exitCode = 1;
  if (options.json) return jsonOut({ ...toJson(result), ...(created ? { branch: created } : {}) });
  printReport(result, options, 'applied');
  if (created) dim(`  On branch ${created} (not committed, not pushed).`);
}

function toJson(result: MigrateResult): Record<string, unknown> {
  return { ...result.report, worklistItems: result.worklist };
}

// ─── Rendering ──────────────────────────────────────────────────────

const MARK: Record<StepReport['status'], string> = {
  applied: chalk.green('✓'),
  'would-apply': chalk.cyan('●'),
  skipped: chalk.gray('-'),
  manual: chalk.yellow('○'),
  error: chalk.red('✗'),
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * The file list a step report prints. Up to 12 files: each one. Longer: a
 * folder with 3 or more files is one line with its count, and the files in
 * any other place (the root, a folder with fewer) are listed singly. Verbose
 * lists every file. The --json output is not built from this.
 */
function fileListLines(files: string[], verbose: boolean): string[] {
  if (verbose || files.length <= 12) return files;
  const dirOf = (f: string): string => { const i = f.lastIndexOf('/'); return i < 0 ? '' : f.slice(0, i); };
  const counts = new Map<string, number>();
  for (const f of files) counts.set(dirOf(f), (counts.get(dirOf(f)) ?? 0) + 1);
  const done = new Set<string>();
  const lines: string[] = [];
  for (const f of files) {
    const dir = dirOf(f);
    const n = counts.get(dir) ?? 0;
    if (dir === '' || n < 3) { lines.push(f); continue; }
    if (done.has(dir)) continue;
    done.add(dir);
    lines.push(`${dir}: ${plural(n, 'file')}`);
  }
  return lines;
}

function kindSummary(byKind: Record<string, number>): string {
  return Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(', ');
}

function printReport(result: MigrateResult, options: MigrateOptions, mode: 'dry-run' | 'applied' | 'status'): void {
  const r = result.report;
  header(r.scope === 'home' ? 'paradigm migrate --home' : 'paradigm migrate');
  kv(r.scope === 'home' ? 'Home' : 'Project', r.scope === 'home' ? path.join(r.root, '.paradigm') : path.basename(r.root));
  if (r.scope === 'project') kv('Config version', r.configVersion);
  kv('CLI version', r.cliVersion);
  kv('Last migrated with', r.migratedWith ?? 'never');
  out('');

  // A manual step is not pending: it is listed under "Needs a person or an agent" below. A dry run
  // lists its follow-ups (the reindex, the instruction files) in their own section, not as pending steps.
  const shown = r.steps.filter((s) => s.status !== 'manual' && !(mode === 'dry-run' && s.followUp));
  if (r.steps.length === 0) {
    success(mode === 'applied' && r.filesChanged.length > 0 ? 'No steps pending; recorded this CLI version.' : 'Nothing to do: every step is applied.');
  } else if (mode === 'applied') {
    out(chalk.bold('Steps'));
    for (const step of r.steps) {
      out(`  ${MARK[step.status]} ${step.id.padEnd(28)} ${chalk.gray(step.message)}`);
      if (step.details && (options.verbose || step.status === 'manual')) {
        for (const d of step.details) dim(`      ${d}`);
      }
    }
  } else if (shown.length > 0) {
    out(chalk.bold(`Pending steps (${shown.length})`));
    for (const step of shown) {
      out(`  ${MARK[step.status]} ${step.id.padEnd(28)} ${chalk.gray(step.message)}`);
      if (step.details) {
        for (const d of step.details) dim(`      ${d}`);
      }
    }
  }

  // Follow-ups: checked after the steps, against what they left. A dry run names the ones an applied run would run.
  if (mode === 'dry-run') {
    const follow = r.steps.filter((s) => s.followUp && s.status === 'would-apply');
    if (options.noSync) {
      out('');
      dim('  Follow-ups skipped (--no-sync): the instruction files and the reindex are not run, so the index may be stale after the steps.');
    } else if (follow.length > 0 || shown.length > 0) {
      out(chalk.bold('Follow-ups after the steps'));
      for (const step of follow) out(`  ${MARK[step.status]} ${step.id.padEnd(28)} ${chalk.gray(step.message)}`);
      dim('  Instruction files are checked again after the steps, from the tree as they leave it.');
    }
  }

  if (r.filesChanged.length > 0) {
    out('');
    out(chalk.bold(mode === 'applied' ? `Files changed (${r.filesChanged.length})` : `Files that would change (${r.filesChanged.length})`));
    for (const line of fileListLines(r.filesChanged, options.verbose === true)) dim(`  ${line}`);
  }
  if (r.filesLeft.length > 0) {
    out('');
    out(chalk.bold(`Left as they are: may hold your text (${r.filesLeft.length})`));
    for (const f of r.filesLeft) dim(`  ${f}`);
  }
  if (r.backups.length > 0) {
    out('');
    out(chalk.bold('Backups'));
    for (const b of r.backups) dim(`  ${b}`);
  }

  // What a command cannot do.
  const manual = r.steps.filter((s) => s.status === 'manual');
  const failed = r.steps.filter((s) => s.status === 'error');
  if (manual.length + failed.length + r.worklist.total + r.homePending > 0) {
    out('');
    out(chalk.bold('Needs a person or an agent'));
    for (const s of failed) out(`  ${chalk.red('✗')} ${s.id}: ${s.message}`);
    for (const s of manual) out(`  ${chalk.yellow('○')} ${s.id}: ${s.message}`);
    if (r.worklist.total > 0) {
      out(`  ${chalk.yellow('○')} Worklist: ${plural(r.worklist.total, 'item')} (${kindSummary(r.worklist.byKind)}). See: paradigm migrate${r.scope === 'home' ? ' --home' : ''} --worklist`);
    }
    if (r.homePending > 0) out(`  ${chalk.yellow('○')} ${plural(r.homePending, 'home step')} pending: run \`paradigm migrate --home\``);
  }

  out('');
  const applied = r.steps.filter((s) => s.status === 'applied').length;
  if (mode === 'applied') {
    const line = `${plural(applied, 'step')} applied, ${plural(r.filesChanged.length, 'file')} changed`;
    if (r.errors > 0) warn(`${line}, ${plural(r.errors, 'error')}.`);
    else success(`${line}.`);
    if (r.steps.some((s) => s.status === 'applied' && s.category === 'hook')) dim('  Hook and settings changes take effect in the next session.');
  } else if (mode === 'dry-run') {
    dim('  Dry run: nothing was written.');
  }
  out('');
}

async function worklistMode(root: string, run: RunOptions): Promise<void> {
  // A status run: checks and derive() only, nothing written.
  const result = await migrateRoot(root, { ...run, status: true, apply: false });
  const items = unionWorklist(result.worklist.filter((i) => !i.derived), result.worklist.filter((i) => i.derived));
  const next = run.next === undefined ? null : Math.max(0, Number.parseInt(String(run.next), 10) || 0);
  if (run.json) {
    return jsonOut({
      root,
      total: items.length,
      byKind: result.report.worklist.byKind,
      items: next === null ? items : [...items].sort((a, b) => Number(!a.file) - Number(!b.file)).slice(0, next),
    });
  }
  if (next !== null) return out(promptBatch(items, next));
  header('Migration worklist');
  if (items.length === 0) {
    success('Empty: nothing is left for a person or an agent.');
    out('');
    return;
  }
  const byKind = new Map<string, StoredWorklistItem[]>();
  for (const item of items) byKind.set(item.kind, [...(byKind.get(item.kind) ?? []), item]);
  for (const [kind, list] of byKind) {
    out('');
    out(`${chalk.bold(kind)} ${chalk.gray(`(${list.length})`)}`);
    for (const item of list) {
      out(`  ${item.target}${item.file && item.file !== item.target ? chalk.gray(`  ${item.file}`) : ''}`);
      dim(`      ${item.why}`);
    }
  }
  out('');
  dim(`  ${plural(items.length, 'item')}. A prompt-ready batch: paradigm migrate --worklist --next 5`);
  out('');
}

async function listMode(root: string, run: RunOptions): Promise<void> {
  const scope = run.scope ?? 'project';
  const result = await migrateRoot(root, { ...run, status: true, apply: false });
  const state = loadMigrationState(root);
  const applied = new Set(state?.applied.map((a) => a.id) ?? []);
  const pending = new Map(result.report.steps.map((s) => [s.id, s]));
  const steps = stepsFor(scope, run.registry);
  if (run.json) {
    return jsonOut(steps.map((m) => ({
      id: m.id, introducedIn: m.introducedIn, category: m.category, scope, auto: m.auto,
      status: pending.has(m.id) ? (m.auto ? 'pending' : 'manual') : applied.has(m.id) ? 'applied' : 'not-needed',
    })));
  }
  header(scope === 'home' ? 'Home steps' : 'All migrations');
  out(chalk.gray(`  ${'Status'.padEnd(8)}${'ID'.padEnd(34)}${'Version'.padEnd(12)}Category`));
  if (steps.length === 0) dim('  (none in this version)');
  for (const m of steps) {
    const mark = pending.has(m.id) ? (m.auto ? chalk.yellow('●') : chalk.yellow('○')) : applied.has(m.id) ? chalk.green('✓') : chalk.gray('-');
    out(`  ${mark}       ${m.id.padEnd(34)}${chalk.gray(m.introducedIn.padEnd(12))}${chalk.gray(m.category)}`);
    if (run.verbose) dim(`          ${m.description}`);
  }
  out('');
  dim('  ✓ = applied  ● = pending (auto)  ○ = pending (manual)  - = not needed');
  out('');
}

// ─── --all ──────────────────────────────────────────────────────────

async function allMode(options: MigrateOptions): Promise<void> {
  // What will be looked at is listed before any project is opened.
  const discovery = discoverProjects({ roots: options.root });
  if (!options.json) {
    out(`paradigm migrate --all: ${plural(discovery.projects.length, 'project')} found (from this machine's session records${options.root?.length ? ` and under ${options.root.join(', ')}` : ''}).`);
    for (const p of discovery.projects) dim(`  ${p.path}`);
    for (const s of discovery.skipped) dim(`  left out: ${s.path} (${s.reason})`);
    out(`The home (${path.join(homeRoot(), '.paradigm')}) is checked and never written by --all.`);
    out('');
  }
  const result = await migrateAll({ ...options, discovery });
  if (result.errors > 0) process.exitCode = 1;
  if (options.json) {
    return jsonOut({
      ...result,
      rows: result.rows.map(({ report, ...row }) => ({ ...row, steps: report?.steps ?? [], filesChanged: report?.filesChanged ?? [], worklist: report?.worklist })),
    });
  }
  printAll(result, options);
}

function table(rows: string[][]): void {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((r) => r[col].length)));
  rows.forEach((row, i) => {
    const line = row.map((cell, col) => (col === row.length - 1 ? cell : cell.padEnd(widths[col] + 2))).join('');
    out(i === 0 ? chalk.gray(`  ${line}`) : `  ${line}`);
  });
}

function printAll(result: AllResult, options: MigrateOptions): void {
  header(`paradigm migrate --all${result.dryRun ? '' : ' --apply'}   (CLI ${result.cliVersion})`);
  out('');
  const inv = result.home.inventory;
  table([
    ['Project', 'Config', 'Migrated with', 'Pending', 'Result'],
    ['~/.paradigm (home)', '-', '-', String(result.home.pending),
      `${result.home.result}; holds ${plural(inv.agents, 'agent file')}, ${plural(inv.notebookEntries, 'notebook entry').replace('entrys', 'entries')}, ${plural(inv.habits, 'habit')}`],
    ...result.rows.map((r) => [r.project, r.configVersion, r.migratedWith ?? 'never', String(r.pending), r.result]),
  ]);
  if (options.verbose) {
    for (const row of result.rows) {
      if (!row.report || row.report.steps.length === 0) continue;
      out('');
      out(chalk.bold(row.project));
      for (const s of row.report.steps) out(`  ${MARK[s.status]} ${s.id.padEnd(28)} ${chalk.gray(s.message)}`);
    }
  }
  if (result.skipped.length > 0) {
    out('');
    dim(`  Left out: ${result.skipped.map((s) => `${path.basename(s.path)} (${s.reason})`).join(', ')}`);
  }
  const unread = result.rows.filter((r) => r.outcome === 'skipped' && r.result.includes('config.yaml'));
  if (unread.length > 0) {
    out('');
    warn(`${plural(unread.length, 'project')} skipped because the config could not be read: ${unread.map((r) => r.project).join(', ')}. Fix .paradigm/config.yaml there (\`paradigm doctor\` names the problem) and run again.`);
  }
  out('');
  const count = (o: string) => result.rows.filter((r) => r.outcome === o).length;
  const parts = [
    plural(result.rows.length, 'project'),
    `${count('up-to-date')} up to date`,
    result.dryRun ? `${count('would-apply')} with steps pending` : `${count('migrated')} migrated`,
    ...(count('skipped') ? [`${count('skipped')} skipped`] : []),
    ...(result.errors ? [plural(result.errors, 'error')] : []),
  ];
  if (result.errors > 0) warn(`${parts.join(', ')}.`); else success(`${parts.join(', ')}.`);
  if (result.dryRun) {
    dim('  Dry run: nothing was written. Per-step detail: --verbose. Apply with: paradigm migrate --all --apply');
    dim('  Applying works on a new branch in each clean repository, commits only with --commit, and never pushes.');
  } else {
    dim('  Nothing was pushed. Review each branch, then merge it yourself.');
  }
  out('');
}

/** The doctor row and the SessionStart line share this text (#migrate-state behindLine). */
export { behindLine };
