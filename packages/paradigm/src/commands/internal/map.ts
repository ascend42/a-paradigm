/**
 * paradigm internal map [--json] [--symbol <symbol> | --file <file>...]
 *
 * Prints the work map (#work-map): components and source files by ownership
 * state, the ways in found by kind, obligations by the state of their tagged
 * checks, the tags, and the derived worklist kinds. With `--symbol` or
 * `--file` it prints the obligation list for that change (#obligations).
 *
 * Read-only (#command-policy): the map is built in memory from the project's
 * files and `.paradigm/map.json` is neither read nor written, so the numbers
 * are the tree as it is now. `paradigm reindex` is what writes the file.
 */

import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { computeWorkMap } from '../../../../paradigm-mcp/src/utils/work-map-store.js';
import { workMapRow } from '../../../../paradigm-mcp/src/utils/ledger-report.js';
import { formatObligationList, obligationsFor } from '../../../../paradigm-mcp/src/utils/obligations.js';
import { out, header, kv, dim, json as jsonOut } from '../../utils/cli-output.js';

export interface MapCommandOptions {
  root?: string;
  json?: boolean;
  symbol?: string;
  file?: string[];
}

export async function mapCommand(options: MapCommandOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const aggregation = await aggregateFromDirectory(root);
  const map = computeWorkMap({ rootDir: root, aggregation });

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
  kv('Scan', `${s.ms} ms`);
  for (const tag of map.checks.invalid.slice(0, 20)) out(`  invalid tag ${tag.file}:${tag.line} ${tag.issue}: ${tag.text}${tag.hint ? ` (${tag.hint})` : ''}`);
  for (const file of Object.keys(map.checks.byFile)) out(`  tagged ${file} (${map.checks.byFile[file].role})`);
  dim('Not scanned:');
  for (const line of map.waysInNotScanned) dim(`  ${line}`);
  dim(`Doctor row: ${workMapRow({ state: 'built', stats: s }).message}`);
}
