/**
 * paradigm sync - Generate IDE instruction files from .paradigm/ config
 */

import * as path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import { log } from '../utils/logger.js';
import { warn } from '../utils/cli-output.js';
import { measureAlwaysOn, overCapLine, surfaceForAdapter, type AlwaysOnSurface } from '../core/always-on-budget.js';
import { ensureHistoryGitattributes, ensureSessionMarkersGitignore, untrackGeneratedState } from '../core/session-markers-gitignore.js';
import {
  getAdapter,
  getAdapterNames,
  loadParadigmFiles,
  resolveSyncTargets,
  syncToIDE,
  writeMcpConfig,
  type SyncPlan,
  writeNestedContexts,
} from '../core/ide-adapters/index.js';

/**
 * #always-on-budget: one warn() line per regenerated always-on surface over
 * the cap. Measures only; never changes what sync wrote.
 */
function warnAlwaysOnOverCap(rootDir: string, adapterNames: string[], quiet?: boolean): void {
  const surfaces = new Set(adapterNames.map(surfaceForAdapter).filter((s): s is AlwaysOnSurface => s !== null));
  if (surfaces.size === 0) return;
  try {
    const budget = measureAlwaysOn(rootDir);
    for (const surface of surfaces) {
      const line = overCapLine(budget, surface);
      if (!line) continue;
      log.command('sync').warn('Always-on text over cap', { surface, cap: budget.cap });
      if (!quiet) warn(line);
    }
  } catch (err) {
    log.command('sync').debug('Always-on budget skipped', { error: (err as Error).message });
  }
}

interface SyncOptions {
  all?: boolean;
  force?: boolean;
  mcp?: boolean;
  nested?: boolean;
  quiet?: boolean;
  target?: string; // alias for ide parameter when called programmatically
  /** Write nothing; `plan.changed` lists what a real run would change. */
  dryRun?: boolean;
  /**
   * SyncPlan: filled with every file this run changed (or would change).
   * `paradigm migrate` passes one to know what its sync step did.
   */
  plan?: SyncPlan;
}

/** `; left N (a symbolic link)`, the words `paradigm migrate` uses for the same targets; empty when none was left. */
function leftNote(plan: SyncPlan): string {
  const n = plan.refused?.length ?? 0;
  return n > 0 ? `; left ${n} (a symbolic link)` : '';
}

/** One line per target left, `<path>: left (<reason>)`, as the plan (and `paradigm migrate`) lists them. */
function printLeft(plan: SyncPlan): void {
  for (const line of plan.refused ?? []) console.log(chalk.yellow(`  ${line}`));
}

export async function syncCommand(ide: string | undefined, options: SyncOptions) {
  const rootDir = process.cwd();
  const spinner = ora();
  const targetIde = options.target || ide;
  const quiet = options.quiet;
  const plan: SyncPlan = options.plan ?? { dryRun: false, changed: [] };
  if (options.dryRun) plan.dryRun = true;
  const dry = { dryRun: plan.dryRun };

  if (!quiet) {
    console.log(chalk.blue('\n🔄 Paradigm Sync\n'));
  }

  // Load Paradigm files
  if (!quiet) spinner.start('Loading .paradigm/ configuration...');
  const files = loadParadigmFiles(rootDir);

  if (!files) {
    if (!quiet) {
      spinner.fail('No .paradigm/ directory found');
      console.log(chalk.gray('\nRun `paradigm init` to initialize Paradigm in this project.\n'));
    }
    log.command('sync').error('Missing .paradigm/ directory');
    if (!quiet) process.exit(1);
    throw new Error('No .paradigm/ directory found');
  }

  if (!quiet) spinner.succeed(`Loaded configuration for ${chalk.cyan(files.projectName)}`);

  // Keep hook session markers (.purpose-paths, .orchestrated, ...) and
  // generated state (indexes, event logs) out of git; untrack any already
  // committed (git rm --cached, files stay on disk; a no-op on later runs).
  if (ensureSessionMarkersGitignore(path.join(rootDir, '.paradigm'), dry)) plan.changed.push('.paradigm/.gitignore');
  // Authored history rows merge line-wise across branches (T-2026-11-06-001).
  if (ensureHistoryGitattributes(rootDir, dry)) {
    plan.changed.push('.gitattributes');
    log.command('sync').info('Wrote the history merge=union block in .gitattributes');
    if (!quiet) console.log(chalk.gray('  .gitattributes: .paradigm/history/log.jsonl merge=union (commit it).'));
  }
  try {
    const untracked = untrackGeneratedState(rootDir, dry);
    plan.changed.push(...untracked.map((f) => `${f} (untracked, kept on disk)`));
    if (untracked.length > 0) {
      log.command('sync').info('Untracked generated .paradigm state', { count: untracked.length });
      if (!quiet) {
        console.log(chalk.gray(`  Untracked ${untracked.length} generated .paradigm file(s) (kept on disk); commit the removal.`));
        if (untracked.some((f) => f === '.paradigm/history/index.yaml' || f.endsWith('/.paradigm/history/index.yaml'))) {
          console.log(chalk.gray('  history/index.yaml is now generated from git and log.jsonl. A branch that still changes it hits one'));
          console.log(chalk.gray('  modify/delete conflict on it when merged or rebased: resolve it as a delete (`git rm .paradigm/history/index.yaml`).'));
          console.log(chalk.gray('  Then run `paradigm hooks install` so the post-commit hook stops writing history.'));
        }
      }
    }
  } catch (err) {
    log.command('sync').warn('Could not untrack generated .paradigm state', { error: (err as Error).message });
  }
  log.command('sync').debug('Configuration loaded', { projectName: files.projectName });

  // --all: every adapter. Bare `paradigm sync`: the targets already in the
  // project, or shift's targets when there are none (#ide-adapters
  // resolveSyncTargets; it used to pick one IDE by detection, Cursor first).
  if (options.all || !targetIde) {
    const names = options.all ? getAdapterNames() : resolveSyncTargets(rootDir);
    const label = options.all ? 'all IDEs' : names.join(', ');
    if (!quiet) console.log(chalk.gray(`\nSyncing ${label}...\n`));

    const tracker = log.operation('sync-all').start('Syncing IDE files', { targets: names });
    const results = names.map((name) => syncToIDE(rootDir, name, files, options.force, plan));

    for (const result of results) {
      if (result.success) {
        if (!quiet) console.log(chalk.green(`  ✓ ${result.ide}`), chalk.gray(`→ ${result.message}`));
        log.operation(`sync-${result.ide}`).success('IDE files generated', { path: result.outputPath });
      } else if (result.left) {
        // Left because of a link on its path: said, not failed (the plan's `refused` lines carry the reason).
        if (!quiet) console.log(chalk.yellow(`  - ${result.ide}`), chalk.gray(`→ ${result.message}`));
        log.operation(`sync-${result.ide}`).warn('Target left (a symbolic link)', { message: result.message });
      } else {
        if (!quiet) console.log(chalk.red(`  ✗ ${result.ide}`), chalk.gray(`→ ${result.message}`));
        log.operation(`sync-${result.ide}`).error('Sync failed', { message: result.message });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failedResults = results.filter(r => !r.success && !r.left);
    if (!quiet) {
      console.log(chalk.gray(`\n${successCount}/${results.length} IDE files generated${leftNote(plan)}.`));
      printLeft(plan);
    }
    warnAlwaysOnOverCap(rootDir, results.filter(r => r.success).map(r => r.ide), quiet);

    if (failedResults.length === 0) {
      tracker.success('IDE files generated', { count: successCount, left: results.length - successCount });
    } else {
      tracker.error('Some IDE syncs failed', { success: successCount, total: results.length });
    }

    // Generate MCP configs for the synced IDEs that support it (unless --no-mcp)
    if (options.mcp !== false) {
      if (!quiet) console.log('');
      for (const name of names) {
        const adapter = getAdapter(name);
        if (adapter?.generateMcpConfig) {
          const mcpResult = writeMcpConfig(rootDir, name, plan);
          if (mcpResult.success) {
            if (!quiet) console.log(chalk.green(`  ✓ MCP config for ${name}`), chalk.gray(`→ ${path.relative(rootDir, mcpResult.path)}`));
            log.component('mcp-config').success('MCP config generated', { ide: name, path: mcpResult.path });
          }
        }
      }
    }

    if (options.nested) {
      for (const name of names) {
        const adapter = getAdapter(name);
        if (!adapter?.generateNestedContexts) continue;
        const nestedResult = writeNestedContexts(rootDir, name, files);
        if (nestedResult.success && nestedResult.count > 0) {
          if (!quiet) console.log(chalk.green(`  ✓ ${nestedResult.message}`));
          log.component('nested-contexts').success('Nested contexts generated', { ide: name, count: nestedResult.count });
        }
      }
    }

    if (!quiet) console.log('');
    // --all keeps its old exit status; a bare sync fails like a single-target sync did.
    // A target left because it is a link is not a failure (it is listed above with its reason).
    if (!options.all && failedResults.length > 0) {
      const failed = results.filter(r => !r.success).map(r => r.message).join('; ');
      if (!quiet) process.exit(1);
      throw new Error(failed);
    }
    return;
  }

  const finalTargetIde = targetIde;

  // Validate IDE
  const adapter = getAdapter(finalTargetIde);
  if (!adapter) {
    if (!quiet) {
      console.log(chalk.red(`\n❌ Unknown IDE: ${finalTargetIde}`));
      console.log(chalk.gray(`\nAvailable IDEs: ${getAdapterNames().join(', ')}\n`));
    }
    log.command('sync').error('Unknown IDE', { ide: finalTargetIde, available: getAdapterNames() });
    if (!quiet) process.exit(1);
    throw new Error(`Unknown IDE: ${finalTargetIde}`);
  }

  // Sync
  const isMultiFile = adapter.multiFile;
  if (!quiet) spinner.start(`Generating ${isMultiFile ? adapter.outputPath + '/' : adapter.outputPath}...`);

  const tracker = log.operation(`sync-${finalTargetIde}`).start('Syncing IDE files', { ide: finalTargetIde });
  const result = syncToIDE(rootDir, finalTargetIde, files, options.force, plan);

  if (result.success) {
    if (!quiet) {
      spinner.succeed(chalk.green(result.message));
      console.log(chalk.gray(`\n  Path: ${result.outputPath}`));

      // Show individual files for multi-file adapters
      if (isMultiFile && adapter.generateFiles) {
        const generatedFiles = adapter.generateFiles(files);
        for (const file of generatedFiles) {
          console.log(chalk.gray(`    └─ ${file.path}`));
        }
      }
    }
    tracker.success('IDE files generated', { ide: finalTargetIde, path: result.outputPath });
    // The adapter's own name, not the raw target (I3): `Claude` resolves to the
    // claude adapter, so its always-on surface is checked too.
    warnAlwaysOnOverCap(rootDir, [adapter.name.toLowerCase()], quiet);

    // Generate MCP config if requested or by default for supporting IDEs
    if (options.mcp !== false && adapter.generateMcpConfig) {
      const mcpResult = writeMcpConfig(rootDir, finalTargetIde, plan);
      if (mcpResult.success) {
        if (!quiet) console.log(chalk.green(`\n  ✓ ${mcpResult.message}`));
        log.component('mcp-config').success('MCP config generated', { ide: finalTargetIde, path: mcpResult.path });
      } else if (!quiet && mcpResult.path) {
        // a refused path (a linked .mcp.json) is said, not passed over
        console.log(chalk.yellow(`\n  ! ${mcpResult.message}`));
      }
    }

    // Generate nested contexts if requested (Claude only currently)
    if (options.nested && adapter.generateNestedContexts) {
      const nestedResult = writeNestedContexts(rootDir, finalTargetIde, files);
      if (nestedResult.success && nestedResult.count > 0) {
        if (!quiet) console.log(chalk.green(`\n  ✓ ${nestedResult.message}`));
        log.component('nested-contexts').success('Nested contexts generated', { ide: finalTargetIde, count: nestedResult.count });
      }
    }

    if (!quiet) console.log('');
  } else if (result.left) {
    // The target is, or is behind, a symbolic link: left as it is, said with the reason, exit 0.
    if (!quiet) {
      spinner.warn(chalk.yellow(`${result.message}${leftNote(plan)}`));
      printLeft(plan);
      console.log('');
    }
    tracker.success('Target left (a symbolic link)', { ide: finalTargetIde, message: result.message });
  } else {
    if (!quiet) spinner.fail(chalk.red(result.message));
    tracker.error('Sync failed', { ide: finalTargetIde, message: result.message });
    if (!quiet) process.exit(1);
    throw new Error(result.message || 'Sync failed');
  }
}
