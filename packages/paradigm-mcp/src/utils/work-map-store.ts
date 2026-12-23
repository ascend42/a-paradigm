/**
 * #work-map-store: builds and loads `.paradigm/map.json`.
 *
 * The map's rules are premise-core's (#work-map, #ways-in, #check-tags); the
 * file list is #project-files and the test-path rule is #test-path. This is
 * the one place they meet, so `paradigm reindex`, `paradigm_reindex`,
 * obligationsFor and the doctor row build and read the map the same way.
 */

import { ruledSituations } from './situation-rulings.js';
import * as fs from 'fs';
import * as path from 'path';
import {
  MAP_FILE,
  buildWorkMap,
  readMapFile,
  type ImportEdgeFile,
  type MapFile,
  type SymbolEntry,
} from '@a-company/premise-core';
import { listProjectFiles } from './project-files.js';
import { loadImportEdges } from './import-edges-store.js';
import { isFixturePath, isTestPath } from './test-path.js';
import { log } from './mcp-logger.js';
import { atomicWrite } from './safe-write.js';

/** What a map is built from: the aggregation's symbols and .purpose paths. */
export interface WorkMapSource {
  rootDir: string;
  aggregation: { symbols: readonly SymbolEntry[]; purposeFiles: readonly string[] };
}

export function workMapPath(rootDir: string): string {
  return path.join(path.resolve(rootDir), MAP_FILE);
}

/**
 * Build the map in memory from the project's files. Reads; writes nothing.
 *
 * `edges` says where the imports of test files come from (the prune
 * candidates need them, #prune-candidates): `'read'` (default) takes the
 * persisted import scan as it is and goes without when there is none;
 * `'memory'` scans in memory when none is persisted (the assessment, which
 * may take seconds); `'none'` never looks. A caller that already holds the
 * scan passes it as `scan` (null for "there is none").
 */
export function computeWorkMap(
  src: WorkMapSource,
  files?: readonly string[],
  opts: { edges?: 'read' | 'memory' | 'none'; scan?: ImportEdgeFile | null } = {},
): MapFile {
  const root = path.resolve(src.rootDir);
  const list = files ?? listProjectFiles(root).files;
  const mode = opts.edges ?? 'read';
  const scan = opts.scan !== undefined ? opts.scan : mode === 'none' ? null : loadImportEdges(root, { build: mode === 'memory' ? 'memory' : false });
  let imports: Record<string, readonly string[]> | null = null;
  if (scan) {
    imports = {};
    for (const file of Object.keys(scan.files)) imports[file] = scan.files[file].imports;
  }
  return buildWorkMap({
    rootDir: root,
    symbols: src.aggregation.symbols,
    purposeFiles: src.aggregation.purposeFiles,
    files: list,
    isTest: isTestPath,
    isFixture: isFixturePath,
    imports,
    // A `confirmed` or `real-case` source counts only with a person's ruling behind it (#situation-rulings).
    ruledSituation: ruledSituations(root),
  }).map;
}

/** Build the map and write it to `.paradigm/map.json`. */
export function rebuildWorkMap(src: WorkMapSource, files?: readonly string[]): MapFile {
  const map = computeWorkMap(src, files);
  // Written through #safe-write (temp file, then rename): a symbolic link at `.paradigm` or at map.json refuses the write.
  atomicWrite(path.resolve(src.rootDir), MAP_FILE, JSON.stringify(map));
  return map;
}

interface Cached {
  mtimeMs: number;
  size: number;
  data: MapFile;
}
const cache = new Map<string, Cached>();
const memory = new WeakMap<object, MapFile>();

/**
 * The persisted map. An existing map is returned as it is: freshness is
 * `paradigm reindex`'s job. When it is absent or not the expected shape,
 * `build` decides: `true` builds and writes it (only inside a Paradigm
 * project), `'memory'` builds without writing, `false` (default) returns
 * null. Null also when a build fails.
 */
export function loadWorkMap(src: WorkMapSource, opts: { build?: boolean | 'memory' } = {}): MapFile | null {
  const root = path.resolve(src.rootDir);
  const file = workMapPath(root);
  try {
    const st = fs.statSync(file);
    const hit = cache.get(root);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.data;
    const data = readMapFile(root, file);
    if (data) {
      cache.set(root, { mtimeMs: st.mtimeMs, size: st.size, data });
      return data;
    }
  } catch {
    // absent: build below when asked
  }
  if (!opts.build) return null;
  try {
    if (opts.build === 'memory' || !fs.existsSync(path.join(root, '.paradigm'))) {
      if (opts.build !== 'memory') return null;
      // One in-memory build per aggregation, not one per call.
      const key = src.aggregation as object;
      let data = memory.get(key);
      if (!data) memory.set(key, (data = computeWorkMap(src)));
      return data;
    }
    const data = rebuildWorkMap(src);
    const st = fs.statSync(file);
    cache.set(root, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch (e) {
    log.component('#work-map-store').warn('The work map could not be built', {
      error: (e as Error)?.message ?? String(e),
    });
    return null;
  }
}
