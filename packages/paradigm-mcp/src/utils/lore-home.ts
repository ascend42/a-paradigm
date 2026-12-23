/**
 * #lore-home: where a lore entry lives (Paradigm 9.0, spec R5).
 *
 * Lore had one home, `.paradigm/lore/` in the repository, so every entry in a
 * public repository was public. An entry now has one of two homes:
 *
 *   repo     `<root>/.paradigm/lore/entries/<date>/<id>.lore`, as before.
 *   private  `<user home>/projects/<repo id>/lore/entries/<date>/<id>.lore`
 *            (#learning-stores `pathFor('lore', 'user', root)`): the same
 *            layout, per repository, outside it. Never copied into the
 *            repository by anything.
 *
 * The home of a new entry is the caller's `home`, else config
 * `lore.default_home` (`repo` | `private`), else `repo`, which is what every
 * earlier version did. A private entry carries `home: private` in its file,
 * so one moved into the repository by hand is recognised: readers label it
 * and the commit guard (#learning-commit-guard) refuses it.
 *
 * Readers merge both homes and label each entry with the home it was READ
 * from; the place a file is in wins over what the file says.
 *
 * Both lore implementations (this package's lore-loader and the CLI's
 * core/lore/storage.ts) call the functions here; neither builds a private
 * path itself.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { assertHomePlacement, pathFor, type PathForOptions } from './learning-stores.js';
import { isLoreFile, isPathSafeLoreId } from './lore-legacy.js';

export type LoreHome = 'repo' | 'private';
export const LORE_HOMES: readonly LoreHome[] = ['repo', 'private'];

const ENTRIES_DIR = 'entries';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `repo` and `public` read as repo; `private` and `user` as private; anything else is null. */
export function readLoreHome(value: unknown): LoreHome | null {
  if (value === 'repo' || value === 'public') return 'repo';
  if (value === 'private' || value === 'user') return 'private';
  return null;
}

/** Config `lore.default_home`, else `repo` (the shipped default, so an upgrade changes nothing). Never throws. */
export function loreDefaultHome(rootDir: string): LoreHome {
  try {
    const config = yaml.load(fs.readFileSync(path.join(path.resolve(rootDir), '.paradigm', 'config.yaml'), 'utf8')) as { lore?: { default_home?: unknown } } | null;
    return readLoreHome(config?.lore?.default_home) ?? 'repo';
  } catch {
    return 'repo';
  }
}

/** The home a record call uses: what the caller asked for, else the project's default. */
export function resolveLoreHome(rootDir: string, asked?: unknown): LoreHome {
  return readLoreHome(asked) ?? loreDefaultHome(rootDir);
}

/**
 * The private lore folder of this repository. Throws LearningHomeError when
 * it would sit under the repository root (a learning home pointed inside the
 * project), so private text cannot be written there.
 */
export function privateLoreDir(rootDir: string, opts: PathForOptions = {}): string {
  const root = path.resolve(rootDir);
  const dir = pathFor('lore', 'user', root, opts);
  // pathFor skips its guard for a root with no repo home; private lore is guarded always.
  assertHomePlacement('user', dir, root);
  return dir;
}

/** The private folder, or null when there is none to read (no home directory, or it would be inside the repository). */
function privateDirOrNull(rootDir: string, opts: PathForOptions): string | null {
  try { return privateLoreDir(rootDir, opts); } catch { return null; }
}

function counterOf(name: string, prefix: string): number {
  if (!name.startsWith(prefix) || !isLoreFile(name)) return 0;
  const m = name.match(/-(\d{3})\.(yaml|lore)$/);
  return m ? Number.parseInt(m[1], 10) : 0;
}

/** An id no entry of this repository has in either home: `L-<date>-<author>-<HHMMSS>-<nnn>`. `author` is already sanitized. */
export function allocatePrivateLoreId(rootDir: string, dateStr: string, sanitizedAuthor: string, timestamp: string, opts: PathForOptions = {}): string {
  const ts = new Date(timestamp);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const prefix = `L-${dateStr}-${sanitizedAuthor}-${pad(ts.getUTCHours())}${pad(ts.getUTCMinutes())}${pad(ts.getUTCSeconds())}`;
  let max = 0;
  for (const dir of [path.join(path.resolve(rootDir), '.paradigm', 'lore', ENTRIES_DIR, dateStr), path.join(privateLoreDir(rootDir, opts), ENTRIES_DIR, dateStr)]) {
    try { for (const name of fs.readdirSync(dir)) max = Math.max(max, counterOf(name, prefix)); } catch { /* no such date yet */ }
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

/** The ids of this repository's private entries of one date: a repo id allocated the same second must not take one of them. Read-only; empty when there are none. */
export function privateLoreIds(rootDir: string, dateStr: string, opts: PathForOptions = {}): Set<string> {
  const out = new Set<string>();
  const base = privateDirOrNull(rootDir, opts);
  if (!base || !DATE_RE.test(dateStr)) return out;
  try {
    for (const name of fs.readdirSync(path.join(base, ENTRIES_DIR, dateStr))) if (isLoreFile(name)) out.add(name.replace(/\.(lore|yaml)$/, ''));
  } catch { /* no private entry that day */ }
  return out;
}

/** The file the Stop hook's lore check reads (paradigm-common.sh, Check 7): its mtime says a lore entry was recorded, in either home. */
export const LORE_RECORDED_MARKER = '.paradigm/.sessions/lore-recorded';

/**
 * Touch the marker after ANY lore record, repo or private. The Stop check is
 * session-scoped and cannot see the private home, so without this a privately
 * recorded entry is not counted and a `lore-required: block` project is
 * blocked for an entry that exists. The file holds a time and nothing of the
 * entry. `.sessions/` is ignored by git. Never throws; skipped when
 * `.paradigm` or the marker is a symbolic link.
 */
export function touchLoreRecorded(rootDir: string): void {
  try {
    const root = path.resolve(rootDir);
    const dotParadigm = path.join(root, '.paradigm');
    if (!fs.lstatSync(dotParadigm).isDirectory()) return;
    const dir = path.join(dotParadigm, '.sessions');
    fs.mkdirSync(dir, { recursive: true });
    if (fs.lstatSync(dir).isSymbolicLink()) return;
    const file = path.join(root, LORE_RECORDED_MARKER);
    try {
      if (fs.lstatSync(file).isSymbolicLink()) return;
    } catch { /* not there yet */ }
    fs.writeFileSync(file, `${new Date().toISOString()}\n`, 'utf8');
  } catch {
    /* a marker: the Stop check falls back to what it can see in the repository */
  }
}

export interface PrivateLoreEntry {
  id: string;
  timestamp: string;
  author: string;
  [key: string]: unknown;
}

/**
 * Write one entry to the private home. The caller has set author and
 * timestamp; an empty `id` is allocated. The file carries `home: private`.
 * Nothing is written in the repository: no timeline rebuild, no index.
 * Returns the entry id.
 */
export function recordPrivateLoreEntry(rootDir: string, entry: PrivateLoreEntry, opts: PathForOptions = {}): string {
  const dateStr = String(entry.timestamp).slice(0, 10);
  if (!DATE_RE.test(dateStr)) throw new Error('Invalid lore timestamp: must start YYYY-MM-DD');
  const sanitized = String(entry.author || 'unknown').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'unknown';
  if (!entry.id) entry.id = allocatePrivateLoreId(rootDir, dateStr, sanitized, entry.timestamp, opts);
  if (!isPathSafeLoreId(entry.id)) throw new Error('Invalid lore entry id: ids use letters, digits, - and _ only');
  const dir = path.join(privateLoreDir(rootDir, opts), ENTRIES_DIR, dateStr);
  const file = path.join(dir, `${entry.id}.lore`);
  assertHomePlacement('user', file, path.resolve(rootDir));
  fs.mkdirSync(dir, { recursive: true });
  // The repository's git state names a branch and a commit, nothing private; the home marker is what the guard keys on.
  const stored = { ...entry, home: 'private' as const };
  fs.writeFileSync(file, yaml.dump(stored, { lineWidth: -1, noRefs: true }), { encoding: 'utf8', mode: 0o600 });
  return entry.id;
}

/** The file of a private entry, or null. The id is joined into a path only when it is path-safe. */
export function privateLoreEntryPath(rootDir: string, entryId: string, opts: PathForOptions = {}): string | null {
  if (!isPathSafeLoreId(entryId)) return null;
  const m = entryId.match(/^L-(\d{4}-\d{2}-\d{2})-/);
  const base = privateDirOrNull(rootDir, opts);
  if (!m || !base) return null;
  for (const ext of ['.lore', '.yaml']) {
    const file = path.join(base, ENTRIES_DIR, m[1], `${entryId}${ext}`);
    try {
      if (fs.lstatSync(file).isFile()) return file;
    } catch { /* not there */ }
  }
  return null;
}

/**
 * Every private entry of this repository, newest date first. `parse` turns
 * raw YAML into the caller's entry type and may throw to skip a file. Each
 * result is labelled `home: 'private'`. Read-only; a missing folder is empty.
 */
export function loadPrivateLoreEntries<T>(
  rootDir: string,
  parse: (raw: Record<string, unknown>) => T,
  range?: { dateFrom?: string; dateTo?: string },
  opts: PathForOptions = {},
): Array<T & { home: 'private' }> {
  const base = privateDirOrNull(rootDir, opts);
  if (!base) return [];
  const entriesPath = path.join(base, ENTRIES_DIR);
  let dates: string[];
  try { dates = fs.readdirSync(entriesPath).filter((d) => DATE_RE.test(d)).sort().reverse(); } catch { return []; }
  const out: Array<T & { home: 'private' }> = [];
  for (const date of dates) {
    if (range?.dateFrom && date < range.dateFrom.slice(0, 10)) continue;
    if (range?.dateTo && date > range.dateTo.slice(0, 10)) continue;
    let names: string[];
    try { names = fs.readdirSync(path.join(entriesPath, date)).filter(isLoreFile).sort(); } catch { continue; }
    for (const name of names) {
      try {
        const file = path.join(entriesPath, date, name);
        if (!fs.lstatSync(file).isFile()) continue;
        const raw = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
        if (!raw || typeof raw !== 'object') continue;
        out.push({ ...(parse(raw) as T & object), home: 'private' } as T & { home: 'private' });
      } catch {
        /* a malformed file is skipped */
      }
    }
  }
  return out;
}

/**
 * Repo entries and private entries as one list, each labelled with the home
 * it was read from, newest first. On the same id the repo entry is kept
 * (#learning-stores union rule).
 */
export function mergeLoreByHome<T extends { id: string; timestamp: string }>(repo: T[], priv: Array<T & { home: 'private' }>): Array<T & { home: LoreHome }> {
  const seen = new Set<string>();
  const out: Array<T & { home: LoreHome }> = [];
  for (const e of repo) {
    seen.add(e.id);
    out.push({ ...e, home: 'repo' });
  }
  for (const e of priv) if (!seen.has(e.id)) out.push(e);
  return out.sort((a, b) => (String(a.timestamp) < String(b.timestamp) ? 1 : String(a.timestamp) > String(b.timestamp) ? -1 : 0));
}

/** A lore entry file path inside a repository: `.paradigm/lore/entries/...` with a lore extension. */
export function isRepoLorePath(relPath: string): boolean {
  const p = relPath.replace(/\\/g, '/');
  const at = p.startsWith('.paradigm/') ? 0 : p.indexOf('/.paradigm/') + 1;
  if (at === 0 && !p.startsWith('.paradigm/')) return false;
  return p.slice(at).startsWith('.paradigm/lore/') && isLoreFile(p);
}

/** Whether lore entry text says it belongs outside the repository (`home: private`, or `user` / `machine`). Unparseable text is checked by line. */
export function isPrivateLoreText(content: string): boolean {
  try {
    const raw = yaml.load(content) as { home?: unknown } | null;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw.home === 'private' || raw.home === 'user' || raw.home === 'machine';
  } catch { /* fall through to the line check */ }
  return /^home:\s*['"]?(private|user|machine)['"]?\s*$/m.test(content);
}
