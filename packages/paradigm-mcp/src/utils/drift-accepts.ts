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

/** The most this reader reads from the end of the record: the latest records, not the whole history (S1). */
const READ_TAIL_BYTES = 64 * 1024;

/** A line is a record when its fields have the types the accept wrote; anything else is skipped. */
function asRecord(v: unknown): DriftAcceptRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const ok = typeof r.at === 'string' && typeof r.aspect === 'string' && typeof r.path === 'string'
    && typeof r.startLine === 'number' && typeof r.endLine === 'number'
    && (typeof r.oldHash === 'string' || r.oldHash === null) && typeof r.newHash === 'string';
  return ok ? (r as unknown as DriftAcceptRecord) : null;
}

/**
 * The latest `limit` records, oldest first. Never throws: a record that cannot be read (a folder at its path, a symbolic
 * link, a file that is not regular, unreadable) gives [], so it cannot change a drift answer (S1). Only a regular file is
 * opened (no symbolic link, no blocking read) and only its last 64 KB is read. A line that is not a record is skipped.
 */
export function latestDriftAccepts(rootDir: string, limit: number): DriftAcceptRecord[] {
  try {
    const file = path.join(rootDir, DRIFT_ACCEPTS_FILE);
    let fd: number;
    try {
      fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    } catch {
      return [];
    }
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return [];
      const start = Math.max(0, st.size - READ_TAIL_BYTES);
      const buf = Buffer.alloc(st.size - start);
      const n = fs.readSync(fd, buf, 0, buf.length, start);
      let text = buf.subarray(0, n).toString('utf8');
      // the first line of a tail may start in the middle of a record: it is dropped
      if (start > 0) {
        const nl = text.indexOf('\n');
        text = nl >= 0 ? text.slice(nl + 1) : '';
      }
      const rows: DriftAcceptRecord[] = [];
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const r = asRecord(JSON.parse(line));
          if (r) rows.push(r);
        } catch {
          // a damaged line is not a record
        }
      }
      return rows.slice(-Math.max(0, limit));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
}

const HEX_COMMIT = /^[0-9a-f]{7,40}$/;

/**
 * The text the baseline had, read from git: the commit the baseline was taken at, then HEAD. The lines are the window of the
 * baseline's length whose exact hash is the old hash, so a shifted file still matches. Null when git has no such text.
 */
export function oldTextFromGit(
  rootDir: string,
  anchor: { file: string; length: number; oldHash: string | null },
  commit: string | null,
): string[] | null {
  if (anchor.oldHash === null) return null;
  const len = anchor.length;
  if (len < 1) return null;
  for (const rev of [commit, 'HEAD']) {
    if (!rev || (rev !== 'HEAD' && !HEX_COMMIT.test(rev))) continue;
    // `./` makes the path relative to the project root (the cwd), where acceptAspectBaselines resolved the file
    const g = gitSpawnRead(['show', `${rev}:./${anchor.file}`], { cwd: rootDir, encoding: 'utf8' });
    if (g.status !== 0 || typeof g.stdout !== 'string') continue;
    const lines = g.stdout.split('\n');
    for (let start = 0; start + len <= lines.length; start++) {
      const window = lines.slice(start, start + len);
      if (crypto.createHash('sha256').update(window.join('\n')).digest('hex') === anchor.oldHash) return window;
    }
  }
  return null;
}
