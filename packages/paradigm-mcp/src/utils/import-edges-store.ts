/**
 * #import-edges-store: builds and loads `.paradigm/import-edges.json`.
 *
 * The scanner and the file shape are premise-core's (#import-edges); the file
 * list is #project-files. This is the one place the two meet, so
 * `paradigm reindex`, `paradigm_reindex` and the ledger slice build the scan
 * the same way.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  IMPORT_EDGES_FILE,
  readImportEdgeFile,
  scanImportEdges,
  type ImportEdgeFile,
} from '@a-company/premise-core';
import { listProjectFiles } from './project-files.js';
import { log } from './mcp-logger.js';
import { atomicWrite, relUnder } from './safe-write.js';
import { safeMkdirAt } from './safe-write.js';

/**
 * Where the scan is kept. PARADIGM_IMPORT_EDGES_FILE (an absolute path)
 * moves it out of the project, for measuring a repository that must not be
 * written to (the ledger baseline script).
 */
export function importEdgesPath(rootDir: string): string {
  const override = process.env.PARADIGM_IMPORT_EDGES_FILE;
  return override && path.isAbsolute(override) ? override : path.join(path.resolve(rootDir), IMPORT_EDGES_FILE);
}

export interface ImportEdgeBuild {
  data: ImportEdgeFile;
  /** Files read in this run (0 when nothing changed). */
  reread: number;
  /** The project file list the scan was taken from, for callers that need it next. */
  files: string[];
}

/**
 * Scan the project and write the result. Warm when a previous scan exists:
 * one stat per TS/JS file, and only changed files are read. `outFile`
 * redirects both the previous-scan read and the write.
 */
export function rebuildImportEdges(rootDir: string, outFile?: string): ImportEdgeBuild {
  const root = path.resolve(rootDir);
  const files = listProjectFiles(root).files;
  const file = outFile ?? importEdgesPath(root);
  const scan = scanImportEdges(root, files, readImportEdgeFile(root, file));
  // Written through #safe-write: a symbolic link at `.paradigm` or at the file refuses the write.
  const rel = relUnder(root, file);
  if (rel) atomicWrite(root, rel, JSON.stringify(scan.data));
  else {
    // PARADIGM_IMPORT_EDGES_FILE or `outFile` moved it out of the project: its own folder is the root.
    safeMkdirAt(path.dirname(file), { root: rootDir });
    atomicWrite(path.dirname(file), path.basename(file), JSON.stringify(scan.data));
  }
  return { data: scan.data, reread: scan.reread, files };
}

interface Cached {
  mtimeMs: number;
  size: number;
  data: ImportEdgeFile;
}
const cache = new Map<string, Cached>();

/**
 * The persisted scan. An existing scan is returned as it is: freshness is
 * `paradigm reindex`'s job, not a per-call check. When it is absent, `build`
 * decides: `true` (default) scans and writes it, `'memory'` scans without
 * writing anything (read-only commands such as `paradigm ripple`), `false`
 * returns null. Null also when a build fails (a read-only checkout).
 */
export function loadImportEdges(rootDir: string, opts: { build?: boolean | 'memory' } = {}): ImportEdgeFile | null {
  const root = path.resolve(rootDir);
  const file = importEdgesPath(root);
  try {
    const st = fs.statSync(file);
    const hit = cache.get(root);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.data;
    const data = readImportEdgeFile(root, file);
    if (data) {
      cache.set(root, { mtimeMs: st.mtimeMs, size: st.size, data });
      return data;
    }
  } catch {
    // absent: build below
  }
  if (opts.build === false) return null;
  try {
    if (opts.build === 'memory') return scanImportEdges(root, listProjectFiles(root).files, null).data;
    // Only a Paradigm project gets a `.paradigm/` file written into it.
    if (!fs.existsSync(path.join(root, '.paradigm'))) return null;
    const data = rebuildImportEdges(root).data;
    const st = fs.statSync(file);
    cache.set(root, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch (e) {
    log.component('#import-edges-store').warn('Import edges could not be built', {
      error: (e as Error)?.message ?? String(e),
    });
    return null;
  }
}
