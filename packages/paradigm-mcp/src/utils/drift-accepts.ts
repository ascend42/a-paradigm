/**
 * #drift-accepts — the record of each `paradigm drift accept` (accept visibility).
 *
 * One JSON line per accepted anchor in .paradigm/events/drift-accepts.jsonl. The file is append-only and tracked by git
 * (the events folder is not in .gitignore), and it sits outside aspect-graph.db, which a reindex rebuilds: a reindex
 * leaves the record as it was. `paradigm drift check` shows the latest records. The old text of an accept is read from
 * git only; nothing else keeps it.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { appendStateFile, safeMkdirAt } from './safe-write.js';
import { gitSpawnRead } from './safe-git.js';

export const DRIFT_ACCEPTS_FILE = '.paradigm/events/drift-accepts.jsonl';

/** One accepted anchor: the aspect, where it is, the lines, both exact hashes and the time of the accept. */
export interface DriftAcceptRecord {
  at: string;
  aspect: string;
  path: string;
  startLine: number;
  endLine: number;
  oldHash: string | null;
  newHash: string;
}

/** Appends the records of one accept. Nothing is written for an empty list. */
export function recordDriftAccepts(rootDir: string, records: DriftAcceptRecord[]): void {
  if (records.length === 0) return;
  const dir = path.join(rootDir, '.paradigm', 'events');
  if (!fs.existsSync(dir)) safeMkdirAt(dir, { root: rootDir });
  appendStateFile(path.join(rootDir, DRIFT_ACCEPTS_FILE), records.map((r) => JSON.stringify(r) + '\n').join(''), { root: rootDir });
}

/** The latest `limit` records, oldest first. A line that does not parse is skipped. */
export function latestDriftAccepts(rootDir: string, limit: number): DriftAcceptRecord[] {
  const file = path.join(rootDir, DRIFT_ACCEPTS_FILE);
  if (!fs.existsSync(file)) return [];
  const rows: DriftAcceptRecord[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as Partial<DriftAcceptRecord>;
      if (r && typeof r.aspect === 'string' && typeof r.path === 'string') rows.push(r as DriftAcceptRecord);
    } catch {
      // a damaged line is not a record
    }
  }
  return rows.slice(-limit);
}

const HEX_COMMIT = /^[0-9a-f]{7,40}$/;

/**
 * The text the baseline had, read from git: the commit the baseline was taken at, then HEAD. The lines are the window of the
 * baseline's length whose exact hash is the old hash, so a shifted file still matches. Null when git has no such text.
 */
export function oldTextFromGit(
  rootDir: string,
  anchor: { path: string; startLine: number; endLine: number; oldHash: string | null },
  commit: string | null,
): string[] | null {
  if (anchor.oldHash === null) return null;
  const len = anchor.endLine - anchor.startLine + 1;
  if (len < 1) return null;
  for (const rev of [commit, 'HEAD']) {
    if (!rev || (rev !== 'HEAD' && !HEX_COMMIT.test(rev))) continue;
    const g = gitSpawnRead(['show', `${rev}:${anchor.path}`], { cwd: rootDir, encoding: 'utf8' });
    if (g.status !== 0 || typeof g.stdout !== 'string') continue;
    const lines = g.stdout.split('\n');
    for (let start = 0; start + len <= lines.length; start++) {
      const window = lines.slice(start, start + len);
      if (crypto.createHash('sha256').update(window.join('\n')).digest('hex') === anchor.oldHash) return window;
    }
  }
  return null;
}
