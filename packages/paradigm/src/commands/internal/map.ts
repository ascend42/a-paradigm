/**
 * paradigm internal map [--json] [--symbol <symbol> | --file <file>...]
 * paradigm internal map --untagged [--for <symbol|path>] [--base <ref>] [--json]
 *
 * Prints the work map (#work-map): components and source files by ownership
 * state, the ways in found by kind, obligations by the state of their tagged
 * checks, the tags, and the derived worklist kinds. With `--symbol` or
 * `--file` it prints the obligation list for that change (#obligations).
 *
 * `--untagged` prints the tagging list (#assessment untaggedFor): for each
 * component that owns a file this branch changed against `--base` (default
 * `main`, tracked and untracked files), its obligations with no tagged check
 * and the test files beside what it owns. `--for` takes one symbol, or a
 * path whose source files are used in place of the branch's changes.
 *
 * Read-only (#command-policy): the map is built in memory from the project's
 * files and `.paradigm/map.json` is neither read nor written, so the numbers
 * are the tree as it is now. `paradigm reindex` is what writes the file.
 */

import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex, resolveSymbol } from '@a-company/premise-core';
import { computeWorkMap } from '../../../../paradigm-mcp/src/utils/work-map-store.js';
import { workMapRow } from '../../../../paradigm-mcp/src/utils/ledger-report.js';
import { formatObligationList, obligationsFor } from '../../../../paradigm-mcp/src/utils/obligations.js';
import { formatUntaggedList, normalizeScopePath, untaggedFor } from '../../../../paradigm-mcp/src/utils/assessment.js';
import { listProjectFiles } from '../../../../paradigm-mcp/src/utils/project-files.js';
import { out, header, kv, dim, error as fail, json as jsonOut } from '../../utils/cli-output.js';

export interface MapCommandOptions {
  root?: string;
  json?: boolean;
  symbol?: string;
  file?: string[];
  untagged?: boolean;
  for?: string;
  base?: string;
}

export async function mapCommand(options: MapCommandOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const aggregation = await aggregateFromDirectory(root);
  const map = computeWorkMap({ rootDir: root, aggregation });

  if (options.untagged) {
    const files = listProjectFiles(root).files;
    const ctx = { rootDir: root, aggregation, files };
    let list;
    if (options.for && /^[#$^!~]/.test(options.for)) {
      const entry = resolveSymbol(buildSymbolIndex(aggregation), options.for).entry;
      if (!entry || entry.declared === false) {
        fail(`${options.for.slice(0, 120)} is not a declared symbol here.`);
        process.exitCode = 1;
        return;
      }
      list = untaggedFor(ctx, map, { from: entry.symbol, symbols: [entry.symbol] });
    } else if (options.for) {
      const dir = normalizeScopePath(root, options.for);
      if (dir === null) {
        fail(`${options.for.slice(0, 120)} is outside this project.`);
        process.exitCode = 1;
        return;
      }
      const inDir = (f: string): boolean => dir === '.' || f === dir || f.startsWith(`${dir}/`);
      list = untaggedFor(ctx, map, { from: dir, files: [...Object.keys(map.owners), ...map.noLedger].filter(inDir) });
    } else {
      const { changedAgainst } = await import('../refactor/index.js');
      const changed = changedAgainst(root, options.base ?? 'main');
      if ('error' in changed) {
        fail(`The branch's changed files could not be listed: ${changed.error}. Name a symbol or a path with --for.`);
        process.exitCode = 1;
        return;
      }
      list = untaggedFor(ctx, map, { from: changed.base, files: changed.files });
    }
    if (options.json) jsonOut(list);
    else for (const line of formatUntaggedList(list)) out(line);
    return;
  }

  if (options.symbol || (options.file && options.file.length > 0)) {
    const ctx = { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
    const target = options.symbol ? { symbol: options.symbol } : { files: options.file ?? [] };
    const list = obligationsFor(ctx, target, { map });
    if (options.json) jsonOut(list);
    else for (const line of formatObligationList(list, options.symbol ?? (options.file ?? []).join(', '))) out(line);
    return;
  }

  if (options.json) {
    jsonOut(map);
    return;
  }
  const s = map.stats;
  header('Work map (built in memory; nothing written)');
  kv('Components', `${s.components.total}: ${s.components.explicit} explicit, ${s.components.derivedName} derived by name, ${s.components.folder} folder only, ${s.components.none} none`);
  kv('Source files', `${s.files}: ${s.owners.explicit} owned by a path, ${s.owners.derivedName} by name, ${s.owners.folder} folder only, ${s.owners.none} with no .purpose above them`);
  kv('Nobody owns', `${s.owners.folder + s.owners.none} source files (folder only plus no ledger)`);
  kv('Ways in', `${s.waysIn.derived} derived (cli ${s.waysIn.byKind.cli}, mcp ${s.waysIn.byKind.mcp}, http ${s.waysIn.byKind.http}, hook ${s.waysIn.byKind.hook}); ${s.waysIn.recorded} recorded on ${s.waysIn.symbolsRecorded} symbols`);
  kv('Flows', `${s.waysIn.flows}: ${s.waysIn.flowsNoneRecorded} none-recorded (of those ${s.waysIn.flowsNoneDerived} none derived through their steps); ${s.situations.flowsWithNone} with no situation`);
  kv('Situations', `${s.situations.total}: ${s.situations.confirmed} confirmed, ${s.situations.realCase} real-case, ${s.situations.assumed} assumed; ${s.situations.ignored} values ignored or read down`);
  kv('Obligations', `${s.obligations.total}: verifies ${s.obligations.verifies}, preserves ${s.obligations.preserves}${s.handlerOnly > 0 ? ` (${s.handlerOnly} handler only)` : ''}, none-tagged ${s.obligations.noneTagged}`);
  kv('Tags', `${s.tags.valid} valid, ${s.tags.invalid} invalid, ${s.tags.keeps} @keeps, in ${s.tags.taggedFiles} of ${s.tags.testFiles} test files`);
  kv('Worklist', Object.entries(s.worklist).map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing derived');
  if (map.prune) {
    const h = map.prune.held;
    kv('Prune', `${map.prune.total} candidate${map.prune.total === 1 ? '' : 's'} for a person to judge, of ${map.prune.untagged} untagged test files; left off: ${h.onlyCheck} may be the only check on what they import, ${h.named} named by a .purpose, script or workflow, ${h.noImports} import no project source, ${h.importsNotKnown} imports not known, ${h.helper} helpers, ${h.partlyTagged} partly tagged`);
  }
  kv('Scan', `${s.ms} ms`);
  for (const tag of map.checks.invalid.slice(0, 20)) out(`  invalid tag ${tag.file}:${tag.line} ${tag.issue}: ${tag.text}${tag.hint ? ` (${tag.hint})` : ''}`);
  for (const file of Object.keys(map.checks.byFile)) out(`  tagged ${file} (${map.checks.byFile[file].role})`);
  dim('Not scanned:');
  for (const line of map.waysInNotScanned) dim(`  ${line}`);
  dim(`Doctor row: ${workMapRow({ state: 'built', stats: s }).message}`);
}
