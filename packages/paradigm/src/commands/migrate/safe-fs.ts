/**
 * #migrate-safe-fs: the file rules every 9.0 migration step and the refactor
 * run go through. A migration is run across many repositories and against the
 * shared home, on files a pull request or another tool may have written, so:
 *
 *   - a path is used only when, after realpath, it is still under the root
 *     it was resolved from (`boundedPath`); a symbolic link is never read as a
 *     data file and never written through (`readDataFile`, `atomicWrite`);
 *   - a data file over DATA_FILE_MAX is left alone, not read;
 *   - YAML is loaded as data only (js-yaml's default schema builds no
 *     functions), and a document whose anchors expand past YAML_NODE_MAX
 *     nodes is refused (`loadYamlData`): an alias bomb is small on disk and
 *     huge once dumped;
 *   - a write is a temp file in the same folder, then a rename;
 *   - a backup never overwrites (`backupOnce`): the first copy of a file in a
 *     run is the original, and that is the one kept.
 *
 * Nothing here executes anything a project file names.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { randomBytes } from 'node:crypto';

/** A notebook entry, agent profile, habit or protocol larger than this is not a file a person wrote by hand: left alone. */
export const DATA_FILE_MAX = 1024 * 1024;
/** Nodes a parsed YAML document may hold when every alias is followed. */
export const YAML_NODE_MAX = 50_000;

function real(p: string): string | null {
  try { return fs.realpathSync.native(p); } catch { return null; }
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * `<root>/<rel>` as an absolute path, or null when it would leave the root:
 * `rel` is absolute or climbs out, or a folder on the way (the deepest one
 * that exists) resolves, through a symbolic link, to somewhere outside the
 * real root. The file itself need not exist.
 */
export function boundedPath(rootDir: string, rel: string): string | null {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 2000 || rel.includes('\0') || path.isAbsolute(rel)) return null;
  const rootReal = real(rootDir);
  if (!rootReal) return null;
  const abs = path.resolve(rootReal, rel);
  if (!isInside(abs, rootReal)) return null;
  // The deepest existing ancestor decides: everything below it does not exist yet.
  let probe = abs;
  for (;;) {
    const r = real(probe);
    if (r) {
      if (!isInside(r, rootReal)) return null;
      break;
    }
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    probe = parent;
  }
  return abs;
}

/** Why `<root>/.paradigm` cannot be migrated in place, or null when it can. */
export function paradigmDirProblem(rootDir: string): string | null {
  const dir = path.join(rootDir, '.paradigm');
  let st: fs.Stats;
  try { st = fs.lstatSync(dir); } catch { return null; }
  if (st.isSymbolicLink()) return '.paradigm is a symbolic link: a migration writes only inside the folder it was asked to migrate, so nothing was read or written';
  const rootReal = real(rootDir);
  const dirReal = real(dir);
  if (rootReal && dirReal && !isInside(dirReal, rootReal)) return '.paradigm resolves outside this folder: nothing was read or written';
  return null;
}

export type DataFile =
  | { ok: true; abs: string; text: string }
  | { ok: false; reason: 'outside' | 'missing' | 'not-a-file' | 'symlink' | 'too-large' | 'unreadable'; says: string };

/** Read `<root>/<rel>` as a data file: bounded, a regular file, not a link, under the size cap. */
export function readDataFile(rootDir: string, rel: string, max: number = DATA_FILE_MAX): DataFile {
  const abs = boundedPath(rootDir, rel);
  if (!abs) return { ok: false, reason: 'outside', says: 'resolves outside the folder being migrated' };
  let st: fs.Stats;
  try { st = fs.lstatSync(abs); } catch { return { ok: false, reason: 'missing', says: 'not there' }; }
  if (st.isSymbolicLink()) return { ok: false, reason: 'symlink', says: 'a symbolic link (never followed)' };
  if (!st.isFile()) return { ok: false, reason: 'not-a-file', says: 'not a regular file' };
  if (st.size > max) return { ok: false, reason: 'too-large', says: `${Math.round(st.size / 1024)} KB, over the ${Math.round(max / 1024)} KB a migration reads` };
  try {
    return { ok: true, abs, text: fs.readFileSync(abs, 'utf8') };
  } catch {
    return { ok: false, reason: 'unreadable', says: 'could not be read' };
  }
}

/** Count the nodes of a parsed value with every shared reference followed; stops at `max + 1`. */
export function countNodes(value: unknown, max: number = YAML_NODE_MAX): number {
  let n = 0;
  const walk = (v: unknown, depth: number): void => {
    if (n > max) return;
    n++;
    if (depth > 200) { n = max + 1; return; }
    if (Array.isArray(v)) { for (const x of v) { walk(x, depth + 1); if (n > max) return; } }
    else if (v && typeof v === 'object') { for (const x of Object.values(v as Record<string, unknown>)) { walk(x, depth + 1); if (n > max) return; } }
  };
  walk(value, 0);
  return n;
}

export type YamlData =
  | { ok: true; value: Record<string, unknown>; aliases: boolean }
  | { ok: false; says: string };

/**
 * Parse YAML text as one mapping. Refused: text that does not parse, a
 * document that is not a mapping, and one whose aliases expand past
 * YAML_NODE_MAX nodes. `aliases` says the text uses an anchor or an alias
 * at all: a step that would re-dump the file leaves such a file alone,
 * because a dump writes every alias out in full.
 */
export function loadYamlData(text: string): YamlData {
  let value: unknown;
  try {
    value = yaml.load(text);
  } catch (err) {
    return { ok: false, says: `does not parse as YAML (${String((err as Error).message).split('\n')[0].slice(0, 80)})` };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, says: 'is not a YAML mapping' };
  if (countNodes(value) > YAML_NODE_MAX) return { ok: false, says: `expands to more than ${YAML_NODE_MAX.toLocaleString('en-US')} values through its anchors` };
  const aliases = /(^|[\s\[{,:-])[&*][A-Za-z0-9_-]+(\s|$|[,\]}])/m.test(text.replace(/^\s*#.*$/gm, ''));
  return { ok: true, value: value as Record<string, unknown>, aliases };
}

/**
 * Write `text` to `<root>/<rel>`: a temp file beside it, then a rename, so a
 * reader never sees half a file and a crash leaves the old one. Refuses a
 * path that leaves the root and a target that is a symbolic link.
 */
export function atomicWrite(rootDir: string, rel: string, text: string): string {
  const abs = boundedPath(rootDir, rel);
  if (!abs) throw new Error(`${rel} resolves outside the folder being migrated`);
  try {
    if (fs.lstatSync(abs).isSymbolicLink()) throw new Error(`${rel} is a symbolic link: not written through`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  // The folder may have been made through a link a moment ago: check again where it really is.
  if (!boundedPath(rootDir, rel)) throw new Error(`${rel} resolves outside the folder being migrated`);
  const tmp = `${abs}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tmp, abs);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* never made */ }
    throw err;
  }
  return abs;
}

/**
 * Copy `<root>/<rel>` to `<backupDir>/<rel>` unless that copy already exists.
 * Returns the backup path; null when the source is not a regular file under
 * the root. Never overwrites: the first copy made in a run is the original.
 * The backup folder ignores itself in git (a `.gitignore` holding `*`), so a
 * backup is never committed by `git add -A`.
 */
export function backupOnce(backupDir: string, rootDir: string, rel: string): string | null {
  const src = boundedPath(rootDir, rel);
  if (!src) return null;
  try {
    const st = fs.lstatSync(src);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  const dest = path.resolve(backupDir, rel);
  if (!isInside(dest, path.resolve(backupDir))) return null;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  selfIgnore(path.dirname(backupDir));
  try {
    fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  return dest;
}

/** Make `dir` ignore everything in it, itself included: a `.gitignore` holding `*`. Written once; never overwritten. */
export function selfIgnore(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.gitignore'), '# Written by Paradigm: nothing in this folder is committed.\n*\n', { encoding: 'utf8', flag: 'wx' });
  } catch {
    /* already there, or the folder is not writable: the caller's write says so */
  }
}

/** Remove `<root>/<rel>` only after its backup exists and holds the same bytes. Returns false, removing nothing, otherwise. */
export function removeAfterBackup(backupDir: string, rootDir: string, rel: string): boolean {
  const src = boundedPath(rootDir, rel);
  const dest = backupOnce(backupDir, rootDir, rel);
  if (!src || !dest) return false;
  try {
    if (!fs.readFileSync(dest).equals(fs.readFileSync(src))) return false;
    fs.unlinkSync(src);
    return true;
  } catch {
    return false;
  }
}
