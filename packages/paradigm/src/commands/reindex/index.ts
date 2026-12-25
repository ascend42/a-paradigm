/**
 * paradigm reindex [path] — rebuild the symbol index from the command line.
 *
 * The CLI form of the MCP tool `paradigm_reindex`: it calls the same
 * `rebuildStaticFiles` (paradigm-mcp tools/reindex.ts) and prints the same
 * compact summary (`summarizeRebuild`). Nothing is reimplemented here.
 *
 * Writes `.paradigm/scan-index.json` (the probe index), `navigator.yaml`, the
 * flow index, the other generated indexes and the lore timeline.
 * `paradigm index` is a deprecated alias (indexAliasCommand) since 8.3.0. Refuses to run outside a Paradigm project, so it
 * never scaffolds a `.paradigm/` directory by accident.
 */

import * as fs from 'fs';
import * as path from 'path';
import { log } from '../../utils/logger.js';
import { out, success, warn, error, dim, kv, kvSafe, warnSafe, termLine, json as jsonOut } from '../../utils/cli-output.js';
import { clearMigrateStatusCache, rebuildStaticFiles, summarizeRebuild } from '../../../../paradigm-mcp/src/tools/reindex.js';
import { unsafeReason } from '../../../../paradigm-mcp/src/utils/safe-write.js';

export interface ReindexOptions {
  /** Print the rebuild summary as JSON (the MCP tool's summary shape). */
  json?: boolean;
  /** Print nothing on success. */
  quiet?: boolean;
}

/**
 * Rebuild the index for the project at `targetPath` (default: cwd).
 * Returns true when the index was rebuilt.
 */
export async function reindexCommand(targetPath: string | undefined, options: ReindexOptions = {}): Promise<boolean> {
  const rootDir = targetPath ? path.resolve(targetPath) : process.cwd();
  // --json and --quiet print nothing but their own output (the JSON must be
  // parseable on its own), so the operation tracker is skipped for them.
  const tracker = options.json || options.quiet ? null : log.command('reindex').start('Rebuilding symbol index');

  const paradigmDir = path.join(rootDir, '.paradigm');
  if (!fs.existsSync(paradigmDir) || !fs.statSync(paradigmDir).isDirectory()) {
    if (options.json) {
      jsonOut({ success: false, error: 'not-a-paradigm-project', fix: 'paradigm shift' });
    } else {
      error('This directory is not a Paradigm project (no .paradigm/ directory).');
      dim('  Set it up first: paradigm shift');
    }
    process.exitCode = 1;
    tracker?.error('Not a Paradigm project');
    return false;
  }

  try {
    const result = await rebuildStaticFiles(rootDir);
    await rebuildLoreTimeline(rootDir);
    clearMigrateStatusCache(rootDir);
    const summary = summarizeRebuild(result);

    if (options.json) {
      jsonOut(summary);
    } else if (!options.quiet) {
      success(`Symbol index rebuilt: ${result.symbolCount} symbol${result.symbolCount === 1 ? '' : 's'}`);
      const breakdown = Object.entries(result.breakdown)
        .filter(([, count]) => count > 0)
        .map(([kind, count]) => `${count} ${kind}`)
        .join(', ');
      if (breakdown) kv('Symbols', breakdown);
      kv('Flows', String(result.flowCount));
      kv('Files written', String(result.filesWritten.length));
      for (const file of result.filesWritten) {
        dim('    ' + file);
      }
      // the baselines this reindex recorded: the first baseline of an anchor is what drift judges it against (R4)
      const recorded = result.aspectGraphStats?.baselinesRecorded;
      if (recorded && recorded.count > 0) kvSafe('Baselines', baselinesLine(recorded));
      for (const f of result.failedSteps ?? []) warnSafe(`${termLine(f.step)} did not finish: ${termLine(f.error)}`);
      const issues = typeof summary.issues === 'number' ? summary.issues : 0;
      const dangling = typeof summary.danglingCount === 'number' ? summary.danglingCount : 0;
      // A build that was refused wrote nothing and removed nothing: say why (the same words as the doctor row).
      if (result.briefIndexStats?.refused) warn(`brief index refused: ${result.briefIndexStats.refused}. The Read hook shows no briefs.`);
      if (issues > 0) warn(`${issues} integrity issue${issues === 1 ? '' : 's'} found. See them with: paradigm doctor`);
      if (dangling > 0) dim(`  ${dangling} reference${dangling === 1 ? '' : 's'} to symbols no .purpose file declares`);
      out('');
    }

    tracker?.success('Symbol index rebuilt', { symbols: result.symbolCount, files: result.filesWritten.length });
    return true;
  } catch (e) {
    const message = (e as Error)?.message ?? String(e);
    if (options.json) {
      jsonOut({ success: false, error: message });
    } else {
      error(`Reindex failed: ${message}`);
    }
    process.exitCode = 1;
    tracker?.error('Reindex failed', { error: message });
    return false;
  }
}

/** The baselines a reindex recorded, for the plain output: the count and at most ten aspect ids, then "and N more" (R4). */
function baselinesLine(b: { count: number; aspects: string[] }): string {
  const shown = b.aspects.slice(0, 10).map((a) => termLine(a)).join(', ');
  const more = b.aspects.length > 10 ? ` and ${b.aspects.length - 10} more` : '';
  return `${b.count} baseline${b.count === 1 ? '' : 's'} recorded for ${shown}${more}`;
}

/**
 * The lore timeline is gitignored generated state (#session-markers-gitignore)
 * that rebuildStaticFiles does not write. The old `paradigm index` rebuilt it,
 * so reindex does too. Non-fatal.
 */
async function rebuildLoreTimeline(rootDir: string): Promise<void> {
  if (!fs.existsSync(path.join(rootDir, '.paradigm', 'lore'))) return;
  // The timeline writer is the lore store's own; checked here before it runs: nothing is written through a symbolic link (#safe-write).
  const linked = unsafeReason(rootDir, '.paradigm/lore/timeline.yaml');
  if (linked) {
    log.command('reindex').warn('Lore timeline not rebuilt: nothing was written', { why: linked });
    return;
  }
  try {
    const { rebuildTimeline } = await import('../../core/lore/storage.js');
    await rebuildTimeline(rootDir);
    // M1: a legacy entry whose date is not YYYY-MM-DD, or whose dated folder is a link, is left and said.
    const { legacyEntriesLeft } = await import('../../../../paradigm-mcp/src/utils/lore-legacy.js');
    for (const entry of legacyEntriesLeft(rootDir)) log.command('reindex').warn('Legacy lore entry left where it is', { entry });
  } catch (e) {
    log.command('reindex').debug('Lore timeline rebuild skipped', { error: (e as Error)?.message ?? String(e) });
  }
}

/**
 * `paradigm index` — deprecated alias of `paradigm reindex` (8.3.0). Prints a
 * one-line warning, then runs the reindex code path. The warning is left out
 * of --json output so the JSON stays parseable on its own.
 */
export async function indexAliasCommand(targetPath: string | undefined, options: ReindexOptions = {}): Promise<boolean> {
  if (!options.json) warn('`paradigm index` is deprecated. Use `paradigm reindex` instead.');
  return reindexCommand(targetPath, options);
}
