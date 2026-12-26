/**
 * Aspect Graph - SQLite graph engine for the Aspect Graph system (v3.5)
 *
 * Stores aspects, code anchors, edges, and traversal metadata in a local
 * SQLite database (.paradigm/aspect-graph.db) powered by sql.js.
 *
 * Provides:
 * - Full rebuild from aggregated SymbolEntry[] (materialize)
 * - Weighted BFS ripple traversal across edges + symbol index references
 * - Heatmap tracking for aspect access frequency
 * - Drift detection for code anchor integrity
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type { SymbolEntry, SymbolIndex } from '@a-company/premise-core';
import { resolveSectionAnchorLines } from '@a-company/premise-core';
import type {
  RippleNode,
  AspectRow,
  AnchorRow,
  EdgeRow,
  HeatmapRow,
  HeatmapAccessType,
  DriftResult,
} from '../types/aspect-graph.js';
import { resolveAnchorPath } from './anchor-path.js';
import { gitDiffSinceCommit, gitSpawnRead } from './safe-git.js';
import { GENERATED_FILE_MAX_BYTES, projectFileState, readProjectBytes, readProjectText } from '@a-company/purpose-core';
import { atomicWrite } from './safe-write.js';
import { contentSearch } from './aspect-fingerprint.js';
import { safeMkdirAt, writeStateFile } from './safe-write.js';

export type { Database };

/** Local alias -- CodeAnchor is defined in premise-core but not re-exported */
type CodeAnchor = NonNullable<SymbolEntry['anchors']>[number];

/**
 * Anchor row incl. the 7.12.0 section-anchor columns (D9). Kept local so the
 * shared AnchorRow type is untouched; both columns are NULL/'lines' on rows
 * written before the migration.
 */
type AnchorRowWithKind = AnchorRow & {
  anchor_kind?: string | null;
  anchor_key?: string | null;
};

/** Section anchor (heading/block) → its resolution key; null for line anchors. */
function sectionAnchorKey(anchor: CodeAnchor): { kind: 'heading' | 'block'; key: string } | null {
  if (anchor.kind === 'heading' && anchor.heading) return { kind: 'heading', key: anchor.heading };
  if (anchor.kind === 'block' && anchor.block) return { kind: 'block', key: anchor.block };
  return null;
}

// ─── sql.js singleton ────────────────────────────────────────────────

/** Cached sql.js SqlJsStatic instance (async init only once) */
let cachedSQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;

async function getSqlJs(): Promise<Awaited<ReturnType<typeof initSqlJs>>> {
  if (!cachedSQL) {
    cachedSQL = await initSqlJs();
  }
  return cachedSQL;
}

// ─── Schema ──────────────────────────────────────────────────────────

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS aspects (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    category TEXT DEFAULT 'rule',
    severity TEXT DEFAULT 'medium',
    value TEXT,
    enforcement TEXT,
    defined_in TEXT NOT NULL,
    tags TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS anchors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    aspect_id TEXT NOT NULL REFERENCES aspects(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    content_hash TEXT,
    normalized_hash TEXT,
    materialized_at_commit TEXT,
    last_verified TEXT,
    drifted INTEGER DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_anchors_file ON anchors(file_path)`,
  `CREATE INDEX IF NOT EXISTS idx_anchors_aspect ON anchors(aspect_id)`,

  `CREATE TABLE IF NOT EXISTS edges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    relation TEXT NOT NULL,
    weight REAL DEFAULT 1.0,
    origin TEXT DEFAULT 'explicit',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source)`,
  `CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target)`,

  `CREATE TABLE IF NOT EXISTS lore_links (
    aspect_id TEXT NOT NULL,
    lore_id TEXT NOT NULL,
    PRIMARY KEY (aspect_id, lore_id)
  )`,

  `CREATE TABLE IF NOT EXISTS search_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query TEXT NOT NULL,
    results_returned TEXT NOT NULL,
    selected_result TEXT,
    timestamp TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_search_query ON search_log(query)`,

  `CREATE TABLE IF NOT EXISTS search_weights (
    query_normalized TEXT NOT NULL,
    aspect_id TEXT NOT NULL,
    weight REAL DEFAULT 1.0,
    hit_count INTEGER DEFAULT 1,
    last_hit TEXT NOT NULL,
    PRIMARY KEY (query_normalized, aspect_id)
  )`,

  `CREATE TABLE IF NOT EXISTS heatmap (
    aspect_id TEXT NOT NULL,
    access_type TEXT NOT NULL,
    count INTEGER DEFAULT 0,
    last_accessed TEXT NOT NULL,
    PRIMARY KEY (aspect_id, access_type)
  )`,
];

// Phase 3: Migrations for existing DBs (nullable columns are safe)
const MIGRATIONS = [
  `ALTER TABLE anchors ADD COLUMN original_content TEXT`,

  `CREATE TABLE IF NOT EXISTS anchor_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    anchor_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    old_start INTEGER,
    old_end INTEGER,
    new_start INTEGER,
    new_end INTEGER,
    old_path TEXT,
    new_path TEXT,
    confidence REAL,
    commit_hash TEXT,
    healed_at TEXT NOT NULL
  )`,

  // 7.12.0 (D9): heading/block anchors. anchor_kind ∈ lines|heading|block,
  // anchor_key = heading text / block id (NULL for line anchors). Idempotent via
  // hasColumn() guard in openAspectGraph (plus the per-migration catch).
  `ALTER TABLE anchors ADD COLUMN anchor_kind TEXT DEFAULT 'lines'`,
  `ALTER TABLE anchors ADD COLUMN anchor_key TEXT`,
];

/** Column-add migrations are skipped when the column already exists. */
const ADD_COLUMN_RE = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/;

function hasColumn(db: Database, table: string, column: string): boolean {
  try {
    const res = db.exec(`PRAGMA table_info(${table})`);
    const rows = res[0]?.values ?? [];
    return rows.some((r) => r[1] === column);
  } catch {
    return false;
  }
}

const FTS_SQL = `CREATE VIRTUAL TABLE IF NOT EXISTS aspects_fts USING fts5(id, description, enforcement, tags)`;

// ─── Query helpers ───────────────────────────────────────────────────

/**
 * Execute a parameterized SELECT and collect all rows as typed objects.
 */
function queryRows<T>(db: Database, sql: string, params?: SqlValue[]): T[] {
  const stmt = db.prepare(sql);
  if (params && params.length > 0) {
    stmt.bind(params);
  }

  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as unknown as T);
  }

  stmt.free();
  return rows;
}

/**
 * Execute a parameterized SELECT returning the first row or null.
 */
function queryOne<T>(db: Database, sql: string, params?: SqlValue[]): T | null {
  const stmt = db.prepare(sql);
  if (params && params.length > 0) {
    stmt.bind(params);
  }

  let result: T | null = null;
  if (stmt.step()) {
    result = stmt.getAsObject() as unknown as T;
  }

  stmt.free();
  return result;
}

// ─── Database lifecycle ──────────────────────────────────────────────

/**
 * Open or create the Aspect Graph SQLite database.
 *
 * Creates all tables if they do not exist. The database file is stored at
 * `<rootDir>/.paradigm/aspect-graph.db`.
 *
 * @param rootDir - Absolute path to the project root directory
 * @returns The sql.js Database instance
 */
export async function openAspectGraph(rootDir: string): Promise<Database> {
  const SQL = await getSqlJs();
  const dbDir = path.join(rootDir, '.paradigm');
  const dbPath = path.join(dbDir, 'aspect-graph.db');

  let db: Database;

  if (fs.existsSync(dbPath)) {
    // the database comes with the project like any other file: it is read under the same rules (#project-file)
    const buffer = readProjectBytes(dbPath, rootDir, { maxBytes: GENERATED_FILE_MAX_BYTES });
    db = new SQL.Database(buffer);
  } else {
    if (!fs.existsSync(dbDir)) {
      safeMkdirAt(dbDir, { root: rootDir });
    }
    db = new SQL.Database();
  }

  // Create core tables
  for (const stmt of SCHEMA_STATEMENTS) {
    db.run(stmt);
  }

  // Try to create FTS5 virtual table (may not be available in all sql.js builds)
  try {
    db.run(FTS_SQL);
  } catch {
    // FTS5 not available in this sql.js build -- degrade gracefully
  }

  // Phase 3 migrations (safe: nullable columns, IF NOT EXISTS)
  for (const migration of MIGRATIONS) {
    const addCol = ADD_COLUMN_RE.exec(migration);
    if (addCol && hasColumn(db, addCol[1], addCol[2])) continue;
    try {
      db.run(migration);
    } catch {
      // Column/table already exists — skip
    }
  }

  return db;
}

/**
 * Save and close the Aspect Graph database.
 *
 * Exports the in-memory database to disk before closing.
 *
 * @param db - The sql.js Database instance
 * @param rootDir - Absolute path to the project root directory (for save path)
 */
export function closeAspectGraph(db: Database, rootDir?: string): void {
  if (rootDir) {
    const data = db.export();
    // Saved by reindex in whatever folder was opened: never through a symbolic link (#safe-write).
    try {
      atomicWrite(rootDir, '.paradigm/aspect-graph.db', Buffer.from(data));
    } catch (err) {
      db.close();
      throw err;
    }
  }
  db.close();
}

// ─── Materialization ─────────────────────────────────────────────────

/**
 * Rebuild the aspect graph from aggregated symbol entries.
 *
 * Clears all existing data and re-populates aspects, anchors, edges, and
 * the FTS5 index from the provided SymbolEntry array (filtered to type='aspect').
 *
 * @param db - The sql.js Database instance
 * @param symbols - All SymbolEntry objects from the aggregated index
 * @param rootDir - Optional project root for git HEAD resolution (Layer 2 drift detection)
 */
export function materializeAspects(
  db: Database,
  symbols: SymbolEntry[],
  rootDir?: string,
  options: MaterializeOptions = {},
): BaselineReport {
  const aspects = symbols.filter((s) => s.type === 'aspect');
  const now = new Date().toISOString();
  const recordBaselines = options.recordBaselines !== false;
  const recordedAspects = new Set<string>();
  let recordedCount = 0;

  // The baselines of the anchors this rebuild keeps: the same aspect, path and lines (or heading/block key). A reindex
  // must not erase them; read before the rows are cleared (#drift-offline-checker).
  const kept = keptBaselines(db, recordBaselines);
  const byCanonicalId = canonicalAspects(aspects);
  // The aspects of a .purpose file that did not parse are not in `symbols`: their rows (with their anchors, baselines and
  // edges) are kept as they were, not erased by a reindex that could not read them (N2).
  const preserved = rowsOfBrokenFiles(db, options.brokenFiles ?? [], rootDir, byCanonicalId);

  // Clear existing data (full rebuild)
  db.run('DELETE FROM anchors');
  db.run('DELETE FROM edges');
  db.run('DELETE FROM aspects');

  // Clear FTS if available
  try {
    db.run('DELETE FROM aspects_fts');
  } catch {
    // FTS not available
  }

  for (const [aspectId, entry] of byCanonicalId) {
    const data = (entry.data ?? {}) as Record<string, unknown>;

    const category = inferCategory(data, entry);
    const severity = inferSeverity(data, entry);
    const value = data.value != null ? String(data.value) : null;
    const enforcement = entry.enforcement ?? (data.enforcement != null ? String(data.enforcement) : null);
    const tags = entry.tags ? JSON.stringify(entry.tags) : null;

    // INSERT aspect
    db.run(
      `INSERT INTO aspects (id, description, category, severity, value, enforcement, defined_in, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        aspectId,
        entry.description ?? '',
        category,
        severity,
        value,
        enforcement,
        entry.filePath,
        tags,
        entry.created ?? now,
        entry.modified ?? now,
      ]
    );

    // INSERT anchors
    if (entry.anchors) {
      for (const anchor of entry.anchors) {
        const section = sectionAnchorKey(anchor);
        if (section) {
          // Heading/block anchor: resolve to the section's CURRENT line range
          // (0/0 when unresolvable — checkDrift reports it as drift).
          const resolved = resolveSectionAnchorRange(anchor, entry.filePath, rootDir);
          const prior = kept.get(anchorKeyOf(aspectId, anchor.path, section.kind, section.key));
          const taken = prior ?? {
            exact: recordBaselines ? resolved.exact : null,
            normalized: recordBaselines ? resolved.normalized : null,
            content: recordBaselines ? resolved.normalizedContent : null,
            commit: null,
          };
          // the commit stored with a baseline holds its text at these lines, or none is: a new baseline asks git, and so does
          // a kept one whose section moved (its lines are the ones the key resolves to now)
          const stays = prior !== undefined && prior.startLine === resolved.startLine && prior.endLine === resolved.endLine;
          const base = {
            ...taken,
            commit: stays ? prior.commit
              : rootDir ? baselineCommit(rootDir, entry.filePath, anchor.path, resolved.startLine, resolved.endLine, taken.exact) : null,
          };
          if (!prior && recordBaselines && resolved.exact != null) {
            recordedCount++;
            recordedAspects.add(aspectId);
          }
          db.run(
            `INSERT INTO anchors (aspect_id, file_path, start_line, end_line, content_hash, normalized_hash, materialized_at_commit, last_verified, original_content, anchor_kind, anchor_key)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [aspectId, anchor.path, resolved.startLine, resolved.endLine, base.exact, base.normalized,
              base.commit, now, base.content, section.kind, section.key]
          );
          continue;
        }

        const { startLine, endLine } = resolveAnchorLines(anchor);
        // A kept baseline stays. A new or moved anchor takes the text the file has now, as drift's first look does.
        const prior = kept.get(anchorKeyOf(aspectId, anchor.path, 'lines', `${startLine}-${endLine}`));
        const purposeDir = rootDir ? path.dirname(path.isAbsolute(entry.filePath) ? entry.filePath : path.resolve(rootDir, entry.filePath)) : undefined;
        const hashes = computeAnchorHash(anchor, rootDir ?? null, purposeDir);
        // A new anchor takes the text the file has now only when the rebuild records baselines; the loop checker does not, so
        // an edit nobody accepted never becomes the baseline (the check then reports it unverified, not clean).
        const base = prior ?? {
          exact: recordBaselines ? hashes.exact : null,
          normalized: recordBaselines ? hashes.normalized : null,
          content: null,
          // the commit a new baseline is stored with holds its text at these lines, or none (findings 1 and 2)
          commit: rootDir && recordBaselines ? baselineCommit(rootDir, entry.filePath, anchor.path, startLine, endLine, hashes.exact) : null,
        };
        if (!prior && recordBaselines && hashes.exact != null) {
          recordedCount++;
          recordedAspects.add(aspectId);
        }

        db.run(
          `INSERT INTO anchors (aspect_id, file_path, start_line, end_line, content_hash, normalized_hash, materialized_at_commit, last_verified, original_content, anchor_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'lines')`,
          [aspectId, anchor.path, startLine, endLine, base.exact, base.normalized, base.commit, now, base.content]
        );
      }
    }

    // INSERT explicit edges from data.edges array
    const explicitEdges = data.edges as Array<{
      source?: string;
      target?: string;
      relation?: string;
      weight?: number;
      origin?: string;
    }> | undefined;

    if (Array.isArray(explicitEdges)) {
      for (const edge of explicitEdges) {
        db.run(
          `INSERT INTO edges (source, target, relation, weight, origin, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            edge.source ?? aspectId,
            edge.target ?? '',
            edge.relation ?? 'related-to',
            edge.weight ?? 1.0,
            edge.origin ?? 'explicit',
            now,
          ]
        );
      }
    }

    // INSERT inferred edges from appliesTo references
    if (entry.appliesTo) {
      for (const target of entry.appliesTo) {
        db.run(
          `INSERT INTO edges (source, target, relation, weight, origin, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [aspectId, target, 'related-to', 0.5, 'inferred', now]
        );
      }
    }

    // Rebuild FTS5 index entry
    try {
      db.run(
        `INSERT INTO aspects_fts (id, description, enforcement, tags)
         VALUES (?, ?, ?, ?)`,
        [aspectId, entry.description ?? '', enforcement ?? '', tags ?? '']
      );
    } catch {
      // FTS not available
    }
  }

  // Put back the rows of the broken files, as they were (N2), with the FTS entry of each aspect.
  for (const row of preserved.aspects) {
    insertRow(db, 'aspects', row);
    try {
      db.run('INSERT INTO aspects_fts (id, description, enforcement, tags) VALUES (?, ?, ?, ?)',
        [row.id as string, (row.description as string | null) ?? '', (row.enforcement as string | null) ?? '', (row.tags as string | null) ?? '']);
    } catch {
      // FTS not available
    }
  }
  for (const row of preserved.anchors) insertRow(db, 'anchors', row);
  for (const row of preserved.edges) insertRow(db, 'edges', row);

  return { count: recordedCount, aspects: [...recordedAspects].sort() };
}

/** What a reindex is told about the .purpose files and the baselines it records (materializeAspects). */
export interface MaterializeOptions {
  /** The .purpose files that did not parse: the aspects they define keep their rows (N2). */
  brokenFiles?: readonly string[];
  /** false: a new anchor gets no baseline, so an edit nobody accepted is never recorded as one (the loop checker). Default true. */
  recordBaselines?: boolean;
}

/** The baselines one rebuild recorded: how many anchors, and the aspect ids they belong to. */
export interface BaselineReport {
  count: number;
  aspects: string[];
}

/** Rows as read from the table, put back as they were. The id of an anchor or an edge is the table's own (not kept). */
function insertRow(db: Database, table: 'aspects' | 'anchors' | 'edges', row: Record<string, unknown>): void {
  const cols = Object.keys(row).filter((c) => table === 'aspects' || c !== 'id');
  db.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => row[c] as SqlValue));
}

/**
 * The rows of the aspects defined in the given .purpose files, when those files are not in the rebuild (they did not
 * parse), with their anchors and their edges. An aspect the rebuild has is not kept here: the rebuild writes it.
 */
function rowsOfBrokenFiles(
  db: Database,
  brokenFiles: readonly string[],
  rootDir: string | undefined,
  rebuilt: Map<string, SymbolEntry>,
): { aspects: Record<string, unknown>[]; anchors: Record<string, unknown>[]; edges: Record<string, unknown>[] } {
  const none = { aspects: [], anchors: [], edges: [] };
  if (brokenFiles.length === 0) return none;
  const absolute = (p: string): string => (path.isAbsolute(p) || !rootDir ? path.normalize(p) : path.resolve(rootDir, p));
  const broken = new Set(brokenFiles.map(absolute));
  const aspects = queryRows<Record<string, unknown> & { id: string; defined_in: string }>(db, 'SELECT * FROM aspects')
    .filter((r) => !rebuilt.has(r.id) && broken.has(absolute(r.defined_in)));
  if (aspects.length === 0) return none;
  const keep = new Set(aspects.map((r) => r.id));
  const anchors = queryRows<Record<string, unknown> & { aspect_id: string }>(db, 'SELECT * FROM anchors').filter((r) => keep.has(r.aspect_id));
  const edges = queryRows<Record<string, unknown> & { source: string }>(db, 'SELECT * FROM edges').filter((r) => keep.has(r.source));
  return { aspects, anchors, edges };
}

/**
 * The aspects a materialize writes, by canonical id. Canonical aspect id: exactly ONE leading '~'. entry.symbol arrives
 * doubled ('~~determinism') when a .purpose declares its aspect key WITH the '~' prefix. Dedupe by canonical id so the
 * same aspect declared bare and prefixed folds to ONE row, preferring the definition carrying anchors (T-2026-06-24-002).
 */
function canonicalAspects(aspects: SymbolEntry[]): Map<string, SymbolEntry> {
  const canonicalAspectId = (sym: string): string => '~' + sym.replace(/^~+/, '');
  const byCanonicalId = new Map<string, SymbolEntry>();
  for (const entry of aspects) {
    const id = canonicalAspectId(entry.symbol);
    const existing = byCanonicalId.get(id);
    if (!existing || (entry.anchors?.length ?? 0) > (existing.anchors?.length ?? 0)) {
      byCanonicalId.set(id, entry);
    }
  }
  return byCanonicalId;
}

/** A baseline a rebuild keeps: the stored hashes, the original text and the commit they were taken at. */
interface KeptBaseline {
  startLine: number;
  endLine: number;
  exact: string | null;
  normalized: string | null;
  content: string | null;
  commit: string | null;
}

function anchorKeyOf(aspectId: string, filePath: string, kind: string, key: string): string {
  return [aspectId, filePath, kind, key].join('\u0000');
}

/** The baselines of every anchor that has one, by aspect, path and lines (or heading/block key). */
function keptBaselines(db: Database, recordBaselines: boolean): Map<string, KeptBaseline> {
  const map = new Map<string, KeptBaseline>();
  const rows = queryRows<{
    aspect_id: string; file_path: string; start_line: number; end_line: number; anchor_kind: string | null;
    anchor_key: string | null; content_hash: string | null; normalized_hash: string | null;
    original_content: string | null; materialized_at_commit: string | null;
  }>(db, 'SELECT aspect_id, file_path, start_line, end_line, anchor_kind, anchor_key, content_hash, normalized_hash, original_content, materialized_at_commit FROM anchors');
  for (const r of rows) {
    if (r.content_hash == null && r.normalized_hash == null) continue;
    // recorded by 9.0.2 without its text: taken anew when this rebuild may record, else left for the check to report
    if (recordBaselines && !hasBaseline(r)) continue;
    const section = r.anchor_kind === 'heading' || r.anchor_kind === 'block';
    const key = section ? (r.anchor_key ?? '') : `${r.start_line}-${r.end_line}`;
    map.set(anchorKeyOf(r.aspect_id, r.file_path, section ? (r.anchor_kind as string) : 'lines', key), {
      startLine: r.start_line, endLine: r.end_line,
      exact: r.content_hash, normalized: r.normalized_hash, content: r.original_content, commit: r.materialized_at_commit,
    });
  }
  return map;
}

/**
 * The keys of the aspect data a rebuild writes for these symbols: each aspect, and each anchor by its aspect, path and
 * lines (or heading/block key). The loop checker compares them with the aspect graph: a difference means the data is
 * out of date.
 */
export function aspectDataKeys(symbols: SymbolEntry[]): string[] {
  const keys: string[] = [];
  for (const [aspectId, entry] of canonicalAspects(symbols.filter((s) => s.type === 'aspect'))) {
    keys.push(`aspect|${aspectId}`);
    for (const anchor of entry.anchors ?? []) {
      const section = sectionAnchorKey(anchor);
      if (section) {
        keys.push(`anchor|${aspectId}|${anchor.path}|${section.kind}|${section.key}`);
      } else {
        const { startLine, endLine } = resolveAnchorLines(anchor);
        keys.push(`anchor|${aspectId}|${anchor.path}|lines|${startLine}-${endLine}`);
      }
    }
  }
  return keys.sort();
}

/** The same keys, read from an aspect graph (see aspectDataKeys). */
export function storedAspectDataKeys(db: Database): string[] {
  const keys = queryRows<{ id: string }>(db, 'SELECT id FROM aspects').map((r) => `aspect|${r.id}`);
  const rows = queryRows<{
    aspect_id: string; file_path: string; start_line: number; end_line: number; anchor_kind: string | null; anchor_key: string | null;
  }>(db, 'SELECT aspect_id, file_path, start_line, end_line, anchor_kind, anchor_key FROM anchors');
  for (const r of rows) {
    keys.push(r.anchor_kind === 'heading' || r.anchor_kind === 'block'
      ? `anchor|${r.aspect_id}|${r.file_path}|${r.anchor_kind}|${r.anchor_key}`
      : `anchor|${r.aspect_id}|${r.file_path}|lines|${r.start_line}-${r.end_line}`);
  }
  return keys.sort();
}

// ─── Queries ─────────────────────────────────────────────────────────

/**
 * Get a single aspect by its ID (e.g., "~token-expiry-24h").
 *
 * @param db - The sql.js Database instance
 * @param aspectId - The aspect symbol identifier
 * @returns The aspect row or null if not found
 */
export function getAspect(db: Database, aspectId: string): AspectRow | null {
  return queryOne<AspectRow>(db, 'SELECT * FROM aspects WHERE id = ?', [aspectId]);
}

/**
 * Get all anchors for a given aspect.
 *
 * @param db - The sql.js Database instance
 * @param aspectId - The aspect symbol identifier
 * @returns Array of anchor rows
 */
export function getAnchorsForAspect(db: Database, aspectId: string): AnchorRow[] {
  return queryRows<AnchorRow>(db, 'SELECT * FROM anchors WHERE aspect_id = ?', [aspectId]);
}

/**
 * Get all edges where the given symbol is the source.
 *
 * @param db - The sql.js Database instance
 * @param symbol - The source symbol identifier
 * @returns Array of edge rows
 */
export function getEdgesFrom(db: Database, symbol: string): EdgeRow[] {
  return queryRows<EdgeRow>(db, 'SELECT * FROM edges WHERE source = ?', [symbol]);
}

/**
 * Get all edges where the given symbol is the target.
 *
 * @param db - The sql.js Database instance
 * @param symbol - The target symbol identifier
 * @returns Array of edge rows
 */
export function getEdgesTo(db: Database, symbol: string): EdgeRow[] {
  return queryRows<EdgeRow>(db, 'SELECT * FROM edges WHERE target = ?', [symbol]);
}

/**
 * Get all edges in both directions for a given symbol.
 *
 * @param db - The sql.js Database instance
 * @param symbol - The symbol identifier
 * @returns Array of edge rows (source or target matches)
 */
export function getAllEdgesFor(db: Database, symbol: string): EdgeRow[] {
  return queryRows<EdgeRow>(
    db,
    'SELECT * FROM edges WHERE source = ? OR target = ?',
    [symbol, symbol]
  );
}

/**
 * Find all aspects that reference a given symbol.
 *
 * Looks through edges and appliesTo references. Also returns the symbol
 * itself if it is an aspect.
 *
 * @param db - The sql.js Database instance
 * @param symbol - The symbol identifier to search for
 * @returns Array of aspect IDs that reference this symbol
 */
export function getAspectsForSymbol(db: Database, symbol: string): string[] {
  const aspectIds = new Set<string>();

  // If the symbol itself is an aspect, include it
  const selfAspect = getAspect(db, symbol);
  if (selfAspect) {
    aspectIds.add(symbol);
  }

  // Find aspects that have edges targeting this symbol
  const edgesTo = getEdgesTo(db, symbol);
  for (const edge of edgesTo) {
    const aspect = getAspect(db, edge.source);
    if (aspect) {
      aspectIds.add(edge.source);
    }
  }

  // Find aspects that have edges from this symbol
  const edgesFrom = getEdgesFrom(db, symbol);
  for (const edge of edgesFrom) {
    const aspect = getAspect(db, edge.target);
    if (aspect) {
      aspectIds.add(edge.target);
    }
  }

  return Array.from(aspectIds);
}

// ─── Recursive Ripple ────────────────────────────────────────────────

/** Internal queue item for BFS traversal */
interface QueueItem {
  symbol: string;
  depth: number;
  path: string[];
  relation: string;
  weight: number;
}

/**
 * Weighted BFS traversal across the aspect graph and symbol index.
 *
 * Starting from `startSymbol`, follows edges in the graph and references
 * in the symbol index. Uses a visited set, maximum depth, minimum weight
 * threshold, and queue size limit to bound the traversal.
 *
 * @param db - The sql.js Database instance
 * @param startSymbol - The symbol to start traversal from
 * @param index - The project's SymbolIndex for reference lookups
 * @param maxDepth - Maximum traversal depth (default 5)
 * @param minWeight - Minimum accumulated weight to continue traversal (default 0.1)
 * @returns Array of RippleNode sorted by weight descending
 */
export function recursiveRipple(
  db: Database,
  startSymbol: string,
  index: SymbolIndex,
  maxDepth = 5,
  minWeight = 0.1
): RippleNode[] {
  const visited = new Set<string>();
  const results: RippleNode[] = [];
  const QUEUE_LIMIT = 1000;

  const queue: QueueItem[] = [
    {
      symbol: startSymbol,
      depth: 0,
      path: [startSymbol],
      relation: 'origin',
      weight: 1.0,
    },
  ];

  while (queue.length > 0 && results.length < QUEUE_LIMIT) {
    const current = queue.shift()!;

    if (visited.has(current.symbol)) continue;
    if (current.depth > maxDepth) continue;
    if (current.weight < minWeight) continue;

    visited.add(current.symbol);

    // Gather aspects attached to this symbol
    const aspects = getAspectsForSymbol(db, current.symbol);

    // Gather anchors for this symbol's aspects
    const anchors: Array<{ path: string; startLine: number; endLine: number; aspect: string }> = [];
    for (const aspectId of aspects) {
      const aspectAnchors = getAnchorsForAspect(db, aspectId);
      for (const anchor of aspectAnchors) {
        anchors.push({
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          aspect: aspectId,
        });
      }
    }

    results.push({
      symbol: current.symbol,
      depth: current.depth,
      path: current.path,
      relation: current.relation,
      weight: current.weight,
      aspects,
      anchors: anchors.length > 0 ? anchors : undefined,
    });

    // Follow graph edges
    const edges = getAllEdgesFor(db, current.symbol);
    for (const edge of edges) {
      const neighbor = edge.source === current.symbol ? edge.target : edge.source;
      if (!visited.has(neighbor)) {
        const newWeight = current.weight * edge.weight;
        if (newWeight >= minWeight) {
          queue.push({
            symbol: neighbor,
            depth: current.depth + 1,
            path: [...current.path, neighbor],
            relation: edge.relation,
            weight: newWeight,
          });
        }
      }
    }

    // Follow symbol index references
    const entry = findSymbolEntry(index, current.symbol);
    if (entry) {
      for (const ref of entry.references) {
        if (!visited.has(ref)) {
          const newWeight = current.weight * 0.5; // index references have implicit 0.5 weight
          if (newWeight >= minWeight) {
            queue.push({
              symbol: ref,
              depth: current.depth + 1,
              path: [...current.path, ref],
              relation: 'references',
              weight: newWeight,
            });
          }
        }
      }

      for (const ref of entry.referencedBy) {
        if (!visited.has(ref)) {
          const newWeight = current.weight * 0.5;
          if (newWeight >= minWeight) {
            queue.push({
              symbol: ref,
              depth: current.depth + 1,
              path: [...current.path, ref],
              relation: 'referenced-by',
              weight: newWeight,
            });
          }
        }
      }
    }
  }

  // Sort by weight descending
  results.sort((a, b) => b.weight - a.weight);

  return results;
}

// ─── Heatmap ─────────────────────────────────────────────────────────

/**
 * Increment the heatmap counter for an aspect and access type.
 *
 * Uses an UPSERT pattern to insert or increment the counter.
 *
 * @param db - The sql.js Database instance
 * @param aspectId - The aspect symbol identifier
 * @param accessType - The type of access (search, ripple, navigate, direct)
 */
export function incrementHeatmap(
  db: Database,
  aspectId: string,
  accessType: HeatmapAccessType
): void {
  const now = new Date().toISOString();

  db.run(
    `INSERT INTO heatmap (aspect_id, access_type, count, last_accessed)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(aspect_id, access_type)
     DO UPDATE SET count = count + 1, last_accessed = ?`,
    [aspectId, accessType, now, now]
  );
}

/**
 * Get top-N heatmap entries, optionally filtered by access type.
 *
 * @param db - The sql.js Database instance
 * @param limit - Maximum number of entries to return (default 20)
 * @param accessType - Optional filter by access type
 * @returns Array of heatmap rows sorted by count descending
 */
export function getHeatmap(
  db: Database,
  limit = 20,
  accessType?: string
): HeatmapRow[] {
  if (accessType) {
    return queryRows<HeatmapRow>(
      db,
      'SELECT * FROM heatmap WHERE access_type = ? ORDER BY count DESC LIMIT ?',
      [accessType, limit]
    );
  }

  return queryRows<HeatmapRow>(
    db,
    'SELECT * FROM heatmap ORDER BY count DESC LIMIT ?',
    [limit]
  );
}

// ─── Drift Detection ─────────────────────────────────────────────────

/**
 * Heal an anchor to new lines: the .purpose file is patched first, and the database row moves (with its new exact hash,
 * when one is given) only once the patch is done. A database and a .purpose file that disagree about where an anchor is
 * would judge the anchor in the wrong place, so an anchor the .purpose file could not be patched for stays where it was.
 */
export function healAnchorLines(
  db: Database,
  rootDir: string,
  anchor: { id: number; aspect_id: string; file_path: string; start_line: number; end_line: number; content_hash: string | null },
  newStart: number,
  newEnd: number,
  newContentHash?: string,
): boolean {
  const aspectRow = queryRows<{ defined_in: string }>(db, 'SELECT defined_in FROM aspects WHERE id = ?', [anchor.aspect_id]);
  if (aspectRow.length === 0) return false;
  if (!healAnchorInPurposeFile(rootDir, aspectRow[0].defined_in, anchor.file_path, anchor.start_line, anchor.end_line, newStart, newEnd)) {
    return false;
  }
  // the commit moves with the lines: it is kept only where it holds the baseline text at the new lines (finding 1)
  const commit = baselineCommit(rootDir, aspectRow[0].defined_in, anchor.file_path, newStart, newEnd, newContentHash ?? anchor.content_hash);
  if (newContentHash !== undefined) {
    db.run('UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?', [newStart, newEnd, newContentHash, commit, anchor.id]);
  } else {
    db.run('UPDATE anchors SET start_line = ?, end_line = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?', [newStart, newEnd, commit, anchor.id]);
  }
  return true;
}

/** The real path of the project root (links followed), or the root as given when it cannot be resolved. */
function realRootDir(rootDir: string): string {
  try {
    return fs.realpathSync(rootDir);
  } catch {
    return rootDir;
  }
}

/** A real file path relative to the project root (the root's real path too: a link to the root is followed on both sides). */
export function relToRoot(rootDir: string, file: string): string {
  return path.relative(realRootDir(rootDir), file);
}

/** HEAD's full commit id, or null when git has no HEAD here. */
function headCommitOf(rootDir: string): string | null {
  const g = gitSpawnRead(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: rootDir, encoding: 'utf8' });
  const sha = typeof g.stdout === 'string' ? g.stdout.trim() : '';
  return g.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

/**
 * The commit a baseline is stored with, for lines of a file (project-relative): HEAD, but only when HEAD holds the baseline's
 * exact text at exactly those lines. A commit that holds other text there would apply its diff to lines that already moved,
 * so it is null instead, and the next drift check finds the text (finding 1 and 2).
 */
export function commitHoldingBaseline(rootDir: string, file: string, startLine: number, endLine: number, exactHash: string | null): string | null {
  if (exactHash === null || startLine < 1 || endLine < startLine) return null;
  const head = headCommitOf(rootDir);
  if (head === null) return null;
  const g = gitSpawnRead(['show', `HEAD:./${file}`], { cwd: rootDir, encoding: 'utf8' });
  if (g.status !== 0 || typeof g.stdout !== 'string') return null;
  const window = g.stdout.split('\n').slice(startLine - 1, endLine).join('\n');
  return crypto.createHash('sha256').update(window).digest('hex') === exactHash ? head : null;
}

/** The commit to store with a baseline at these lines of an anchor's file (see commitHoldingBaseline), or null. */
export function baselineCommit(rootDir: string, definedIn: string, filePath: string, startLine: number, endLine: number, exactHash: string | null): string | null {
  const found = anchorFileOf(filePath, path.dirname(path.resolve(rootDir, definedIn)), rootDir);
  if (found.state !== 'found') return null;
  return commitHoldingBaseline(rootDir, relToRoot(rootDir, found.file), startLine, endLine, exactHash);
}

/** Options for checkDrift. The defaults are the MCP tool's: git is used, and a first check records baselines. */
export interface DriftOptions {
  /**
   * The read-only check (the loop builtin): git is never run, and an anchor that needs git or a recorded baseline is
   * reported with status 'unverified' instead of being judged. Nothing here is saved by the caller either.
   */
  offline?: boolean;
  /** Check only the anchors of these aspects (ids with the leading '~'). */
  aspectIds?: string[];
  /**
   * Offline: the .purpose file each aspect is defined in now, by aspect id (see aspectPurposeFiles). A purpose-relative
   * anchor resolves from this file, never from the folder the database was built in.
   */
  purposeFiles?: ReadonlyMap<string, string>;
  /** How much the searches of this check may do together (newSearchBudget() when left out). */
  searchBudget?: SearchBudget;
}

/**
 * The .purpose file each aspect is defined in, read from the aggregated symbols (the files as they are now), by the
 * canonical aspect id. The offline drift check resolves anchors from it (DriftOptions.purposeFiles).
 */
export function aspectPurposeFiles(rootDir: string, symbols: SymbolEntry[]): Map<string, string> {
  const files = new Map<string, string>();
  for (const [aspectId, entry] of canonicalAspects(symbols.filter((s) => s.type === 'aspect'))) {
    files.set(aspectId, path.resolve(rootDir, entry.filePath));
  }
  return files;
}

/**
 * Where an anchor's file is, for every drift check (the project root first, then the .purpose folder, as
 * resolveAnchorPath does) — but a folder that may not be read is 'unreadable' and not 'missing' (only ENOENT and ENOTDIR
 * mean missing), and a file outside the project is 'outside-root'. Nothing is refused by git here: it is not run.
 */
export function anchorFileOf(
  anchorPath: string,
  purposeDir: string,
  rootDir: string,
): { state: 'found'; file: string } | { state: 'missing' } | { state: 'unreadable' } | { state: 'outside-root' } {
  const candidates = path.isAbsolute(anchorPath) ? [anchorPath] : [path.join(rootDir, anchorPath), path.resolve(purposeDir, anchorPath)];
  // the project may be reached through a link, and the database may name the .purpose file by either path of the root
  const roots = [rootDir, realRootDir(rootDir)];
  const insideRoot = (file: string): boolean => roots.some((root) => {
    const rel = path.relative(root, file);
    return !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
  });
  // outside-root only when every candidate is outside; a candidate outside the project is never looked at (N1). An inside
  // candidate that does not exist is missing, not outside (S4).
  if (!candidates.some(insideRoot)) return { state: 'outside-root' };
  for (const file of candidates) {
    if (!insideRoot(file)) continue;
    const real = projectFileState(file, rootDir);
    if (real.state === 'missing') continue;
    return real;
  }
  return { state: 'missing' };
}

/** What finding a baseline again needs of an anchor's row. */
export interface BaselineRow {
  start_line: number;
  end_line: number;
  content_hash: string | null;
  normalized_hash: string | null;
  materialized_at_commit: string | null;
}

const sha256 = (text: string): string => crypto.createHash('sha256').update(text).digest('hex');

/** Whether a text is the baseline: by its exact hash, or by the hash that ignores spacing. */
function isBaselineText(text: string, row: BaselineRow): boolean {
  return (row.content_hash != null && sha256(text) === row.content_hash)
    || (row.normalized_hash != null && sha256(normalizeForHash(text)) === row.normalized_hash);
}

/** True for a whole-file anchor (0-0): it has no lines, so its text changed or it did not, and it is never searched for. */
export function isWholeFile(row: { start_line: number; end_line: number }): boolean {
  return row.start_line === 0 && row.end_line === 0;
}

/** The hash of no text at all. */
const EMPTY_HASH = sha256('');

/**
 * False when nothing was recorded for a row: no hash, or a whole-file anchor (0-0) as 9.0.2 recorded it. That version hashed
 * the lines 0 to 0, so the row holds the hash of no text in both columns, whatever the file held. A file that really is
 * empty still matches it by its exact hash. Since then an empty whole file is recorded without a normalized hash
 * (baselineHashes), so the two are told apart.
 */
export function hasBaseline(row: { start_line: number; end_line: number; content_hash: string | null; normalized_hash: string | null }): boolean {
  if (row.content_hash == null && row.normalized_hash == null) return false;
  return !(isWholeFile(row) && row.content_hash === EMPTY_HASH && row.normalized_hash === EMPTY_HASH);
}

/** The hashes to record for a row: those of its text, but no normalized hash for a whole file that is empty (hasBaseline). */
export function baselineHashes(row: { start_line: number; end_line: number }, exact: string, normalized: string): { exact: string; normalized: string | null } {
  return { exact, normalized: isWholeFile(row) && exact === EMPTY_HASH ? null : normalized };
}

/**
 * How much searching a drift check may do, in bytes hashed. The row keeps only hashes of the baseline, and a hash says
 * nothing about a part of its text, so every window has to be hashed whole: lines times length. The work is therefore
 * bounded, and a search that would pass the bound says so (never clean, never modified).
 */
export interface SearchBudget { perSearch: number; left: number }
/** One search: about a second. A 20,000-line file with a 1,000-line anchor stays inside it. */
const SEARCH_MAX_BYTES = 2_000_000_000;
/** All the searches of one check together. */
const CHECK_SEARCH_MAX_BYTES = 4 * SEARCH_MAX_BYTES;
/** What one hash call costs besides its text, in bytes. */
const HASH_CALL_COST = 1024;
/** What preparing a file for a search costs, per byte. */
const PREPARE_COST = 8;

export function newSearchBudget(perSearch = SEARCH_MAX_BYTES, all = CHECK_SEARCH_MAX_BYTES): SearchBudget {
  return { perSearch, left: all };
}

/**
 * The first lines of the other places in the file that hold the baseline text (a window of the anchor's length, slid over
 * it), at most `most` of them: more than one is ambiguous whatever their number. Null when the budget ran out before the
 * answer was known. Both texts of the file are laid out once, so a window is a slice of them and nothing is copied.
 */
export function baselinePlaces(lines: string[], row: BaselineRow, budget: SearchBudget, most = 2): number[] | null {
  const len = row.end_line - row.start_line + 1;
  const places: number[] = [];
  if (isWholeFile(row) || !(len >= 1) || len > lines.length) return places;
  let left = Math.min(budget.perSearch, budget.left);
  const spend = (cost: number): boolean => {
    if (cost > left) return false;
    left -= cost;
    budget.left -= cost;
    return true;
  };

  if (!spend(PREPARE_COST * lines.reduce((sum, line) => sum + line.length + 1, 0))) return null;
  const exact = layOut(lines);
  // normalizeForHash works line by line, so a window of the normalized lines is the normalized window
  const normalized = layOut(lines.map(normalizeForHash), true);
  const holds = (text: LaidOut, start: number, hash: string | null): boolean | null => {
    if (hash == null) return false;
    const bytes = text.window(start - 1, start - 2 + len);
    if (!spend(bytes.length + HASH_CALL_COST)) return null;
    return crypto.createHash('sha256').update(bytes).digest('hex') === hash;
  };

  for (let start = 1; start + len - 1 <= lines.length && places.length < most; start++) {
    if (start === row.start_line) continue;
    let same = holds(exact, start, row.content_hash);
    if (same === false) same = holds(normalized, start, row.normalized_hash);
    if (same === null) return null;
    if (same) places.push(start);
  }
  return places;
}

/** Lines joined into one text, with the bytes of every run of them at hand. */
interface LaidOut { window(first: number, last: number): Buffer }

/** Lays lines out as one text; `skipEmpty` leaves the empty ones out, as normalizeForHash does. */
function layOut(lines: string[], skipEmpty = false): LaidOut {
  const kept = skipEmpty ? lines.filter((line) => line !== '') : lines;
  const text = Buffer.from(kept.join('\n'), 'utf8');
  // for line i: where the first kept line at or after it starts
  const starts = new Float64Array(lines.length + 1);
  let at = 0;
  for (let i = 0; i < lines.length; i++) {
    starts[i] = at;
    if (!skipEmpty || lines[i] !== '') at += Buffer.byteLength(lines[i], 'utf8') + 1;
  }
  starts[lines.length] = at;
  // the newline after the last line of a run is not part of it; a run with no kept line is the empty text
  return { window: (first, last) => text.subarray(starts[first], Math.max(starts[first], starts[last + 1] - 1)) };
}

/** Where the baseline of an anchor whose lines hold another text is now. */
export type BaselineSearch =
  | { state: 'shifted'; startLine: number; endLine: number; exactHash: string; resolvedBy: 'git-line-mapping' | 'baseline-text' }
  | { state: 'ambiguous' }
  | { state: 'gone' }
  | { state: 'not-searched' };

/**
 * Finds the baseline of a line anchor again: the one rule of the live check (MCP) and `paradigm drift check` (CLI). Git's
 * line mapping from the commit the baseline was taken at comes first, and counts only when the lines it names hold the
 * baseline text. Else the text is looked for in the file: one place is where the anchor is now; several are ambiguous,
 * which is drift and never clean; none means the text is gone (modified). A search that would pass the budget is not
 * finished (not-searched): the anchor was not judged.
 */
export function findBaselineAgain(rootDir: string, file: string, lines: string[], row: BaselineRow, budget: SearchBudget): BaselineSearch {
  if (isWholeFile(row)) return { state: 'gone' };
  const found = (startLine: number, endLine: number, resolvedBy: 'git-line-mapping' | 'baseline-text'): BaselineSearch =>
    ({ state: 'shifted', startLine, endLine, exactHash: sha256(lines.slice(startLine - 1, endLine).join('\n')), resolvedBy });
  if (row.materialized_at_commit) {
    const m = computeLineShift(rootDir, relToRoot(rootDir, file), row.materialized_at_commit, row.start_line, row.end_line);
    if (m && m.currentStart !== row.start_line && m.currentStart >= 1 && m.currentEnd <= lines.length
      && isBaselineText(lines.slice(m.currentStart - 1, m.currentEnd).join('\n'), row)) {
      return found(m.currentStart, m.currentEnd, 'git-line-mapping');
    }
  }
  const places = baselinePlaces(lines, row, budget);
  if (places === null) return { state: 'not-searched' };
  if (places.length > 1) return { state: 'ambiguous' };
  return places.length === 1 ? found(places[0], places[0] + row.end_line - row.start_line, 'baseline-text') : { state: 'gone' };
}

/** An anchor the check could not judge (see DriftResult.unverified). */
function unverifiedResult(anchor: AnchorRowWithKind, reason: NonNullable<DriftResult['unverified']>): DriftResult {
  return {
    aspectId: anchor.aspect_id,
    path: anchor.file_path,
    startLine: anchor.start_line,
    endLine: anchor.end_line,
    status: 'unverified',
    resolvedBy: 'none',
    exists: true,
    drifted: false,
    unverified: reason,
  };
}

/**
 * Check if code at anchor locations has changed since last materialization.
 *
 * Reads the actual files at anchor line ranges, computes a SHA-256 hash of
 * the content, and compares against the stored content_hash. Optionally
 * scoped to a single aspect.
 *
 * @param db - The sql.js Database instance
 * @param rootDir - Absolute path to the project root directory
 * @param aspectId - Optional aspect ID to scope the check
 * @param autoHeal - Auto-update anchors for high-confidence shifts (default: true)
 * @param suggestThreshold - Minimum score to suggest relocation (default: 0.7, configurable via drift.suggest-threshold in config.yaml)
 * @param healThreshold - Minimum score to auto-heal (default: 0.85, configurable via drift.auto-heal-threshold in config.yaml)
 * @returns Array of drift results for each anchor
 */
export function checkDrift(
  db: Database,
  rootDir: string,
  aspectId?: string,
  autoHeal: boolean = true,
  suggestThreshold: number = 0.7,
  healThreshold: number = 0.85,
  options: DriftOptions = {},
): DriftResult[] {
  const anchorRows: AnchorRowWithKind[] = aspectId
    ? queryRows<AnchorRowWithKind>(db, 'SELECT * FROM anchors WHERE aspect_id = ?', [aspectId])
    : queryRows<AnchorRowWithKind>(db, 'SELECT * FROM anchors');

  const results: DriftResult[] = [];
  const scope = options.aspectIds ? new Set(options.aspectIds) : null;
  const budget = options.searchBudget ?? newSearchBudget();
  // the anchors of one file mostly follow each other: it is read once for them, not once for each
  let last = { file: '', lines: [] as string[] };

  for (const anchor of anchorRows) {
    if (scope && !scope.has(anchor.aspect_id)) continue;
    // Look up the .purpose file the aspect was defined in so we can
    // resolve purpose-dir-relative anchors (writer-rewrite convention)
    // alongside project-root-relative ones. Shared with reader via
    // utils/anchor-path.ts — see Option B fix in v6.0.5.
    // Offline, the .purpose file is the one the project has now (options.purposeFiles): a copy of the project, or one
    // whose original folder is gone, is judged where it is.
    let definedIn: string | undefined;
    if (options.purposeFiles) {
      definedIn = options.purposeFiles.get(anchor.aspect_id);
      if (options.offline && definedIn === undefined) {
        results.push(unverifiedResult(anchor, 'no-purpose-file'));
        continue;
      }
    } else {
      const aspectRow = queryRows<{ defined_in: string }>(
        db,
        'SELECT defined_in FROM aspects WHERE id = ?',
        [anchor.aspect_id],
      );
      definedIn = aspectRow[0]?.defined_in;
    }
    const purposeDir = definedIn
      ? path.dirname(path.isAbsolute(definedIn) ? definedIn : path.resolve(rootDir, definedIn))
      : rootDir;

    // the file must really be inside the project and be a regular file, live as offline (#project-file)
    const found = anchorFileOf(anchor.file_path, purposeDir, rootDir);
    if (found.state === 'unreadable' || found.state === 'outside-root') {
      results.push(unverifiedResult(anchor, found.state));
      continue;
    }
    if (found.state === 'missing') {
      results.push({
        aspectId: anchor.aspect_id,
        path: anchor.file_path,
        startLine: anchor.start_line,
        endLine: anchor.end_line,
        status: 'missing',
        resolvedBy: 'none',
        exists: false,
        drifted: true,
      });
      continue;
    }
    const absolutePath = found.file;

    // Heading/block anchors (D9): re-resolve the KEY first, then hash the range.
    // A missing heading/block is drift — no git line-shift or content-search heal.
    if ((anchor.anchor_kind === 'heading' || anchor.anchor_kind === 'block') && anchor.anchor_key) {
      results.push(checkSectionAnchorDrift(db, rootDir, anchor, absolutePath, options.offline === true));
      continue;
    }

    let read = false;
    try {
      if (last.file !== absolutePath) last = { file: absolutePath, lines: readProjectText(absolutePath, rootDir).split('\n') };
      read = true;
      const { lines } = last;
      // Offline, a line range the file does not have is unverified: an empty slice would hash like an empty baseline.
      const covered = coveredLines(anchor.start_line, anchor.end_line, lines.length);
      if (options.offline && (covered.start < 1 || covered.end < covered.start || covered.end > lines.length)) {
        results.push(unverifiedResult(anchor, 'out-of-range'));
        continue;
      }
      const startIdx = Math.max(0, covered.start - 1);
      const endIdx = Math.min(lines.length, covered.end);
      const sliceContent = lines.slice(startIdx, endIdx).join('\n');
      const currentExactHash = crypto.createHash('sha256').update(sliceContent).digest('hex');

      // Layer 1a: Exact hash match
      if (anchor.content_hash != null && currentExactHash === anchor.content_hash) {
        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: 'clean',
          resolvedBy: 'exact-hash',
          exists: true,
          drifted: false,
        });

        if (anchor.drifted === 1) {
          db.run('UPDATE anchors SET drifted = 0 WHERE id = ?', [anchor.id]);
        }
        // a file that really is empty, recorded by 9.0.2: recorded as one from now on
        if (!hasBaseline(anchor)) db.run('UPDATE anchors SET normalized_hash = NULL WHERE id = ?', [anchor.id]);
        continue;
      }

      // Layer 1b: Normalized hash match (cosmetic change only)
      const currentNormalizedHash = crypto.createHash('sha256').update(normalizeForHash(sliceContent)).digest('hex');

      if (hasBaseline(anchor) && anchor.normalized_hash != null && currentNormalizedHash === anchor.normalized_hash) {
        // Cosmetic drift — whitespace/formatting changed but content is the same
        // Auto-heal: update the exact hash to the current value
        db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?', [currentExactHash, baselineHashes(anchor, currentExactHash, currentNormalizedHash).normalized, anchor.id]);

        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: 'cosmetic',
          resolvedBy: 'normalized-hash',
          exists: true,
          drifted: false,
        });
        continue;
      }

      // No hash stored yet (first check after materialization without rootDir)
      if (!hasBaseline(anchor)) {
        // Offline, nothing is saved: a first record would read as a pass that is never compared, so it is unverified.
        if (options.offline) {
          results.push(unverifiedResult(anchor, 'no-baseline'));
          continue;
        }
        // Store both hashes now
        db.run(
          'UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?',
          [currentExactHash, baselineHashes(anchor, currentExactHash, currentNormalizedHash).normalized, anchor.id]
        );

        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: 'clean',
          resolvedBy: 'exact-hash',
          exists: true,
          drifted: false,
        });
        continue;
      }

      // Offline, git is not run and nothing is searched but the file itself: the baseline text at another place in the
      // file means git could place the anchor (unverified, never a pass or a fail); text nowhere in the file is modified.
      if (options.offline) {
        const places = baselinePlaces(lines, anchor, budget, 1);
        if (places === null || places.length > 0) {
          results.push(unverifiedResult(anchor, places === null ? 'search-too-long' : 'needs-git'));
          continue;
        }
        db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: 'modified',
          resolvedBy: 'none',
          exists: true,
          currentContent: sliceContent,
          drifted: true,
        });
        continue;
      }

      // Layer 2: the baseline is found again (git's line mapping, then its text in the file), by the rule the CLI uses too
      const again = findBaselineAgain(rootDir, absolutePath, lines, anchor, budget);
      if (again.state === 'not-searched') {
        results.push(unverifiedResult(anchor, 'search-too-long'));
        continue;
      }
      if (again.state === 'shifted') {
        // the row moves (with the hash of the text now there) only once its .purpose file was patched
        const healed = autoHeal && healAnchorLines(db, rootDir, anchor, again.startLine, again.endLine, again.exactHash);
        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: healed ? again.startLine : anchor.start_line,
          endLine: healed ? again.endLine : anchor.end_line,
          status: 'shifted',
          resolvedBy: again.resolvedBy,
          exists: true,
          drifted: false,
          suggestedStart: again.startLine,
          suggestedEnd: again.endLine,
          autoHealed: healed,
        });
        continue;
      }
      if (again.state === 'ambiguous') {
        db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: 'ambiguous',
          resolvedBy: 'none',
          exists: true,
          drifted: true,
        });
        continue;
      }

      // Layer 3: Content fingerprint search (Phase 3)
      if (anchor.original_content && !isWholeFile(anchor)) {
        // offline returned above, so only the live check reaches here: git may be used
        const searchResult = contentSearch(rootDir, anchor.file_path, anchor.original_content, autoHeal, true);

        // the anchor's own lines are no other place: text that changed where it is was modified, not relocated
        const elsewhere = searchResult.suggestedPath !== undefined || searchResult.suggestedStart !== anchor.start_line;
        if (searchResult.found && elsewhere && searchResult.score >= suggestThreshold) {
          const isAutoHeal = autoHeal && searchResult.score >= healThreshold && !searchResult.suggestedPath;

          // Auto-relocate within the same file: the row moves only once its .purpose file was patched; otherwise the
          // relocation is only suggested below (drifted, not healed)
          if (isAutoHeal && searchResult.suggestedStart && searchResult.suggestedEnd
            && healAnchorLines(db, rootDir, anchor, searchResult.suggestedStart, searchResult.suggestedEnd)) {
            // Record in anchor_history
            try {
              db.run(
                `INSERT INTO anchor_history (anchor_id, action, old_start, old_end, new_start, new_end, confidence, healed_at)
                 VALUES (?, 'relocated', ?, ?, ?, ?, ?, ?)`,
                [anchor.id, anchor.start_line, anchor.end_line, searchResult.suggestedStart, searchResult.suggestedEnd, searchResult.score, new Date().toISOString()]
              );
            } catch { /* history table optional */ }

            results.push({
              aspectId: anchor.aspect_id,
              path: anchor.file_path,
              startLine: searchResult.suggestedStart,
              endLine: searchResult.suggestedEnd,
              status: 'relocated',
              resolvedBy: 'content-search',
              exists: true,
              similarity: searchResult.similarity,
              suggestedStart: searchResult.suggestedStart,
              suggestedEnd: searchResult.suggestedEnd,
              autoHealed: true,
              drifted: false,
            });
            continue;
          }

          // Score 0.7-0.85 or cross-file: suggest but don't auto-apply
          results.push({
            aspectId: anchor.aspect_id,
            path: searchResult.suggestedPath || anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'relocated',
            resolvedBy: 'content-search',
            exists: true,
            similarity: searchResult.similarity,
            suggestedStart: searchResult.suggestedStart,
            suggestedEnd: searchResult.suggestedEnd,
            autoHealed: false,
            drifted: true,
          });
          continue;
        }
      }

      // Real drift — content genuinely changed, Layer 3 couldn't find it
      db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);

      results.push({
        aspectId: anchor.aspect_id,
        path: anchor.file_path,
        startLine: anchor.start_line,
        endLine: anchor.end_line,
        status: 'modified',
        resolvedBy: 'none',
        exists: true,
        currentContent: sliceContent,
        drifted: true,
      });
    } catch {
      // A file that cannot be read is unverified: nothing was compared, so it is neither a pass nor a change.
      if (!read) {
        results.push(unverifiedResult(anchor, 'unreadable'));
        continue;
      }
      results.push({
        aspectId: anchor.aspect_id,
        path: anchor.file_path,
        startLine: anchor.start_line,
        endLine: anchor.end_line,
        status: 'modified',
        resolvedBy: 'none',
        exists: true,
        drifted: true,
      });
    }
  }

  return results;
}

// ─── Section anchors (heading / block, D9) ───────────────────────────

function hashSlice(lines: string[], startLine: number, endLine: number): {
  sliceContent: string; exact: string; normalized: string; normalizedContent: string;
} {
  const startIdx = Math.max(0, startLine - 1);
  const endIdx = Math.min(lines.length, endLine);
  const sliceContent = lines.slice(startIdx, endIdx).join('\n');
  const normalizedContent = normalizeForHash(sliceContent);
  return {
    sliceContent,
    exact: crypto.createHash('sha256').update(sliceContent).digest('hex'),
    normalized: crypto.createHash('sha256').update(normalizedContent).digest('hex'),
    normalizedContent,
  };
}

/**
 * Resolve a heading/block anchor to its current line range (+ baseline hashes)
 * at materialize time. Unresolvable (no rootDir, missing file, missing section)
 * → 0/0 with null hashes; checkDrift then reports it.
 */
function resolveSectionAnchorRange(
  anchor: CodeAnchor,
  definedIn: string,
  rootDir?: string,
): { startLine: number; endLine: number; exact: string | null; normalized: string | null; normalizedContent: string | null } {
  const none = { startLine: 0, endLine: 0, exact: null, normalized: null, normalizedContent: null };
  if (!rootDir) return none;
  const purposeDir = definedIn
    ? path.dirname(path.isAbsolute(definedIn) ? definedIn : path.resolve(rootDir, definedIn))
    : rootDir;
  const resolution = resolveAnchorPath(anchor.path, purposeDir, rootDir);
  if (!resolution.exists) return none;
  try {
    const content = readProjectText(resolution.resolvedPath, rootDir);
    const range = resolveSectionAnchorLines(content, anchor);
    if (!range) return none;
    const h = hashSlice(content.split('\n'), range.startLine, range.endLine);
    return { ...range, exact: h.exact, normalized: h.normalized, normalizedContent: h.normalizedContent };
  } catch {
    return none;
  }
}

/**
 * Drift check for a heading/block anchor row: re-resolve the key against the
 * live file, then hash the resolved range. The key is authoritative, so a
 * section that merely MOVED is clean (row lines updated, .purpose untouched);
 * a renamed/removed heading or block is drift (status 'missing', file exists).
 */
function checkSectionAnchorDrift(db: Database, rootDir: string, anchor: AnchorRowWithKind, absolutePath: string, offline = false): DriftResult {
  const base = { aspectId: anchor.aspect_id, path: anchor.file_path };
  try {
    const content = readProjectText(absolutePath, rootDir);
    const kind = anchor.anchor_kind as 'heading' | 'block';
    const key = anchor.anchor_key as string;
    const range = resolveSectionAnchorLines(content, kind === 'heading' ? { kind, heading: key } : { kind, block: key });

    if (!range) {
      db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
      return {
        ...base, startLine: anchor.start_line, endLine: anchor.end_line,
        status: 'missing', resolvedBy: 'none', exists: true, drifted: true,
      };
    }

    const h = hashSlice(content.split('\n'), range.startLine, range.endLine);
    const clean = { ...base, startLine: range.startLine, endLine: range.endLine, exists: true, drifted: false };
    // the lines or the hash of the baseline change: the commit stored with it must hold that text at those lines, or none
    // is stored (commitHoldingBaseline). Offline no git is run and nothing is saved, so the row's commit stays.
    const commit = (): string | null => (offline ? anchor.materialized_at_commit
      : commitHoldingBaseline(rootDir, relToRoot(rootDir, absolutePath), range.startLine, range.endLine, h.exact));

    if (anchor.content_hash == null && anchor.normalized_hash == null) {
      if (offline) return unverifiedResult(anchor, 'no-baseline');
      db.run(
        'UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, normalized_hash = ?, original_content = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?',
        [range.startLine, range.endLine, h.exact, h.normalized, h.normalizedContent, commit(), anchor.id],
      );
      return { ...clean, status: 'clean', resolvedBy: 'exact-hash' };
    }
    if (h.exact === anchor.content_hash) {
      const moved = range.startLine !== anchor.start_line || range.endLine !== anchor.end_line;
      db.run('UPDATE anchors SET start_line = ?, end_line = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?',
        [range.startLine, range.endLine, moved ? commit() : anchor.materialized_at_commit, anchor.id]);
      return { ...clean, status: 'clean', resolvedBy: 'exact-hash' };
    }
    if (h.normalized === anchor.normalized_hash) {
      db.run(
        'UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?',
        [range.startLine, range.endLine, h.exact, commit(), anchor.id],
      );
      return { ...clean, status: 'cosmetic', resolvedBy: 'normalized-hash' };
    }

    db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
    return {
      ...base, startLine: range.startLine, endLine: range.endLine,
      status: 'modified', resolvedBy: 'none', exists: true, currentContent: h.sliceContent, drifted: true,
    };
  } catch {
    if (offline) return unverifiedResult(anchor, 'unreadable');
    return {
      ...base, startLine: anchor.start_line, endLine: anchor.end_line,
      status: 'modified', resolvedBy: 'none', exists: true, drifted: true,
    };
  }
}

/** One anchor an accept action takes the current text of as its baseline (see acceptAspectBaselines). */
export interface AcceptedAnchor {
  path: string;
  startLine: number;
  endLine: number;
  /** The exact hash the anchor had (null when it had none, as in a database built without baselines). */
  oldHash: string | null;
  /** The exact hash of the anchor's current text. */
  newHash: string;
  /** The current text of the anchor, one entry per line. */
  newText: string[];
  /** The commit the baseline was taken at (null when it was taken without git). */
  commit: string | null;
  /** The file the anchor was read from, relative to the project root (for `git show <rev>:./<file>`). */
  file: string;
  /** The number of lines the old baseline had (its row's length, also for a heading or block anchor). */
  oldLength: number;
}

/**
 * Accept the current text of every anchor of one aspect as its baseline: the reviewed edit becomes the thing drift judges
 * the anchor against. Every anchor is read first; when one cannot be read (or is not a line range the file has), nothing
 * is written and the reason names it. The lines of a line anchor do not change; a heading or block anchor takes the lines
 * its key resolves to now.
 */
export function acceptAspectBaselines(
  db: Database,
  rootDir: string,
  aspectId: string,
  purposeFiles: ReadonlyMap<string, string>,
): { ok: true; anchors: AcceptedAnchor[] } | { ok: false; reason: string } {
  const rows = queryRows<AnchorRowWithKind>(db, 'SELECT * FROM anchors WHERE aspect_id = ?', [aspectId]);
  if (rows.length === 0) return { ok: false, reason: `${aspectId} has no code anchor in the aspect data` };
  const definedIn = purposeFiles.get(aspectId);
  if (definedIn === undefined) return { ok: false, reason: `${aspectId} is defined in no .purpose file of this project` };
  const purposeDir = path.dirname(definedIn);

  const planned: Array<{ row: AnchorRowWithKind; file: string; startLine: number; endLine: number; exact: string; normalized: string; content: string; sliceContent: string }> = [];
  for (const row of rows) {
    const where = `${row.file_path}:${row.start_line}-${row.end_line}`;
    const found = anchorFileOf(row.file_path, purposeDir, rootDir);
    if (found.state !== 'found') {
      return { ok: false, reason: `${where} cannot be read (${found.state}), so ${aspectId} was not accepted` };
    }
    let content: string;
    try {
      content = readProjectText(found.file, rootDir);
    } catch {
      return { ok: false, reason: `${where} cannot be read, so ${aspectId} was not accepted` };
    }
    if (row.anchor_kind === 'heading' || row.anchor_kind === 'block') {
      const range = row.anchor_key
        ? resolveSectionAnchorLines(content, row.anchor_kind === 'heading' ? { kind: 'heading', heading: row.anchor_key } : { kind: 'block', block: row.anchor_key })
        : null;
      if (!range) return { ok: false, reason: `${where}: the ${row.anchor_kind} is not in the file, so ${aspectId} was not accepted` };
      const h = hashSlice(content.split('\n'), range.startLine, range.endLine);
      planned.push({ row, file: found.file, startLine: range.startLine, endLine: range.endLine, exact: h.exact, normalized: h.normalized, content: h.normalizedContent, sliceContent: h.sliceContent });
      continue;
    }
    const lines = content.split('\n');
    const covered = coveredLines(row.start_line, row.end_line, lines.length);
    if (covered.start < 1 || covered.end < covered.start || covered.end > lines.length) {
      return { ok: false, reason: `${where} is not a line range the file has, so ${aspectId} was not accepted` };
    }
    const h = hashSlice(lines, covered.start, covered.end);
    planned.push({ row, file: found.file, startLine: covered.start, endLine: covered.end, exact: h.exact, normalized: h.normalized, content: '', sliceContent: h.sliceContent });
  }

  const anchors: AcceptedAnchor[] = [];
  for (const p of planned) {
    if (p.row.anchor_kind === 'heading' || p.row.anchor_kind === 'block') {
      db.run(
        'UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, normalized_hash = ?, original_content = ?, drifted = 0 WHERE id = ?',
        [p.startLine, p.endLine, p.exact, p.normalized, p.content, p.row.id],
      );
    } else {
      db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?', [p.exact, baselineHashes(p.row, p.exact, p.normalized).normalized, p.row.id]);
    }
    // the accepted text is the baseline, so the commit that holds it is stored with it, or none (finding 2)
    db.run('UPDATE anchors SET materialized_at_commit = ? WHERE id = ?', [commitHoldingBaseline(rootDir, relToRoot(rootDir, p.file), p.startLine, p.endLine, p.exact), p.row.id]);
    anchors.push({
      path: p.row.file_path,
      startLine: p.startLine,
      endLine: p.endLine,
      oldHash: hasBaseline(p.row) ? p.row.content_hash : null,
      newHash: p.exact,
      newText: p.sliceContent.split('\n'),
      commit: p.row.materialized_at_commit ?? null,
      file: relToRoot(rootDir, p.file),
      oldLength: p.row.end_line - p.row.start_line + 1,
    });
  }
  return { ok: true, anchors };
}

// ─── Internal helpers ────────────────────────────────────────────────

/**
 * Resolve a CodeAnchor's lines field into a startLine/endLine pair.
 */
/**
 * The lines an anchor covers in a file of `count` lines. A whole-file anchor (0-0, what a path with no range gives) covers
 * every line, so it is hashed and judged as the file (finding 4); any other range is as written.
 */
export function coveredLines(startLine: number, endLine: number, count: number): { start: number; end: number } {
  return startLine === 0 && endLine === 0 ? { start: 1, end: count } : { start: startLine, end: endLine };
}

function resolveAnchorLines(anchor: CodeAnchor): { startLine: number; endLine: number } {
  const { lines } = anchor;

  if (typeof lines === 'number') {
    // Single line
    return { startLine: lines, endLine: lines };
  }

  if (Array.isArray(lines)) {
    if (lines.length === 2) {
      // Range: [start, end] per CodeAnchor type definition
      return { startLine: lines[0], endLine: lines[1] };
    }
    // Multiple lines: use min/max
    return {
      startLine: Math.min(...lines),
      endLine: Math.max(...lines),
    };
  }

  return { startLine: 1, endLine: 1 };
}

// ─── Layer 2: Git-aware line mapping ────────────────────────────────

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

export interface LineMapping {
  originalStart: number;
  originalEnd: number;
  currentStart: number;
  currentEnd: number;
}

/**
 * Parse unified diff output into structured hunks.
 * Handles the @@ -oldStart,oldCount +newStart,newCount @@ format.
 */
export function parseUnifiedDiffHunks(diffOutput: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  const hunkPattern = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm;

  let match: RegExpExecArray | null;
  while ((match = hunkPattern.exec(diffOutput)) !== null) {
    hunks.push({
      oldStart: parseInt(match[1], 10),
      oldCount: match[2] !== undefined ? parseInt(match[2], 10) : 1,
      newStart: parseInt(match[3], 10),
      newCount: match[4] !== undefined ? parseInt(match[4], 10) : 1,
    });
  }

  return hunks;
}

/**
 * Compute how an anchor's line range shifted based on git diff hunks.
 * Returns null if a hunk overlaps the anchor (content was modified in-place).
 */
export function computeLineShift(
  rootDir: string,
  filePath: string,
  fromCommit: string,
  originalStart: number,
  originalEnd: number,
): LineMapping | null {
  // No shell: filePath comes from a .purpose anchor and fromCommit from the
  // graph, both repo content. gitDiffSinceCommit refuses non-hex commit ids.
  const diff = gitDiffSinceCommit(rootDir, fromCommit, filePath);
  if (diff === null) return null; // refused, git not available, or file not tracked

  if (!diff.trim()) {
    // No changes to this file since commit — lines haven't shifted
    return { originalStart, originalEnd, currentStart: originalStart, currentEnd: originalEnd };
  }

  const hunks = parseUnifiedDiffHunks(diff);
  let offset = 0;

  for (const hunk of hunks) {
    const hunkOldEnd = hunk.oldStart + hunk.oldCount;

    // Hunk is entirely before the anchor — accumulate offset
    if (hunkOldEnd <= originalStart) {
      offset += (hunk.newCount - hunk.oldCount);
      continue;
    }

    // Hunk overlaps the anchor range — can't just shift, content was modified
    if (hunk.oldStart < originalEnd) {
      return null;
    }

    // Hunk is after the anchor — stop accumulating
    break;
  }

  if (offset === 0) return null; // No shift needed

  return {
    originalStart,
    originalEnd,
    currentStart: originalStart + offset,
    currentEnd: originalEnd + offset,
  };
}

/**
 * Update anchor line numbers in a .purpose file.
 * Performs a surgical string replacement of the anchor reference.
 */
export function healAnchorInPurposeFile(
  rootDir: string,
  purposeFilePath: string,
  anchorFilePath: string,
  oldStart: number,
  oldEnd: number,
  newStart: number,
  newEnd: number,
): boolean {
  const absolutePurpose = path.isAbsolute(purposeFilePath)
    ? purposeFilePath
    : path.join(rootDir, purposeFilePath);

  // the path comes from the database (project content): only a .purpose file really inside the project is ever written
  if (path.basename(absolutePurpose) !== '.purpose' || projectFileState(absolutePurpose, rootDir).state !== 'found') return false;

  try {
    const content = readProjectText(absolutePurpose, rootDir);

    // Build the old anchor string: "file.ts:15-35" or "file.ts:15"
    const oldAnchor = oldStart === oldEnd
      ? `${anchorFilePath}:${oldStart}`
      : `${anchorFilePath}:${oldStart}-${oldEnd}`;
    const newAnchor = newStart === newEnd
      ? `${anchorFilePath}:${newStart}`
      : `${anchorFilePath}:${newStart}-${newEnd}`;

    if (!content.includes(oldAnchor)) return false;

    const updated = content.replace(oldAnchor, newAnchor);
    // A .purpose lives in the source tree: the checks start at the project root, so a linked folder on the way is refused (L4).
    writeStateFile(absolutePurpose, updated, { root: rootDir });
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalize content before hashing to ignore cosmetic changes.
 * Strips trailing whitespace, removes blank lines, and collapses internal whitespace.
 */
export function normalizeForHash(content: string): string {
  return content
    .split('\n')
    .map(line => line.trimEnd())
    .filter(line => line.trim() !== '')
    .map(line => line.replace(/\s+/g, ' '))
    .join('\n');
}

/**
 * Compute SHA-256 hashes of an anchor's content for drift detection.
 * Returns both exact and normalized hashes, or null if the file cannot be read.
 *
 * Resolves anchor paths via the shared `resolveAnchorPath` helper so the
 * writer (materialize) and reader (checkDrift) agree on which file an
 * anchor points to. `purposeDir` defaults to `rootDir` when not provided —
 * callers that know the .purpose file's directory should pass it so
 * `..`-prefixed (purpose-dir-relative) anchors resolve correctly.
 */
function computeAnchorHash(
  anchor: CodeAnchor,
  rootDir: string | null,
  purposeDir?: string,
): { exact: string | null; normalized: string | null; normalizedContent: string | null } {
  if (!rootDir) return { exact: null, normalized: null, normalizedContent: null };

  const resolution = resolveAnchorPath(anchor.path, purposeDir ?? rootDir, rootDir);
  const absolutePath = resolution.resolvedPath;

  if (!resolution.exists) return { exact: null, normalized: null, normalizedContent: null };

  try {
    const fileContent = readProjectText(absolutePath, rootDir);
    const lines = fileContent.split('\n');
    const range = resolveAnchorLines(anchor);
    const covered = coveredLines(range.startLine, range.endLine, lines.length);
    const startIdx = Math.max(0, covered.start - 1);
    const endIdx = Math.min(lines.length, covered.end);
    const sliceContent = lines.slice(startIdx, endIdx).join('\n');
    const normalizedContent = normalizeForHash(sliceContent);
    const exact = crypto.createHash('sha256').update(sliceContent).digest('hex');
    const { normalized } = baselineHashes({ start_line: range.startLine, end_line: range.endLine }, exact, crypto.createHash('sha256').update(normalizedContent).digest('hex'));
    return { exact, normalized, normalizedContent };
  } catch {
    return { exact: null, normalized: null, normalizedContent: null };
  }
}

/**
 * Infer the aspect category from its data and entry properties.
 *
 * Priority: explicit data.category > description heuristic > default 'rule'
 */
function inferCategory(data: Record<string, unknown>, entry: SymbolEntry): string {
  if (typeof data.category === 'string') return data.category;

  const desc = (entry.description ?? '').toLowerCase();

  if (/\b(must|require|always)\b/.test(desc)) return 'rule';
  if (/\b(decided|chose)\b/.test(desc)) return 'decision';
  if (/\b(limit|cannot)\b/.test(desc)) return 'constraint';
  if (/\b(set to|configured|value)\b/.test(desc)) return 'configuration';

  return 'rule';
}

/**
 * Infer the aspect severity from its data and entry tags.
 *
 * Priority: explicit data.severity > tag heuristic > default 'medium'
 */
function inferSeverity(data: Record<string, unknown>, entry: SymbolEntry): string {
  if (typeof data.severity === 'string') return data.severity;

  const tags = entry.tags ?? [];

  if (tags.includes('critical')) return 'critical';
  if (tags.includes('security') || tags.includes('compliance')) return 'high';

  return 'medium';
}

/**
 * Look up a symbol entry in the index by its symbol string.
 */
function findSymbolEntry(index: SymbolIndex, symbol: string): SymbolEntry | undefined {
  for (const entry of index.entries.values()) {
    if (entry.symbol === symbol) {
      return entry;
    }
  }
  return undefined;
}
