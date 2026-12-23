/**
 * #safe-write: the one writer for generated state under a folder a repository
 * controls (`<root>/.paradigm/...`), and for the machine-home folders reindex
 * fills. A clone can bring symbolic links with it, so a write, an append or a
 * delete here never goes through one:
 *
 *   - the root is resolved once (realpath); every path segment below it, the
 *     target included, is `lstat`ed and a symbolic link at any of them refuses
 *     the operation (`linkOnPath`);
 *   - the deepest folder that exists must still resolve inside the real root
 *     (`boundedPath`);
 *   - a write is a temp file made with `wx` in the target's own folder, then a
 *     rename, so a reader never sees half a file and a planted temp name is
 *     never written through.
 *
 * Nothing is created, written or removed when a check fails: the function
 * throws UnsafePathError (or returns false / null where it says so).
 *
 * `packages/paradigm/src/commands/migrate/safe-fs.ts` re-exports
 * `boundedPath`, `isInside` and `atomicWrite` from here for the CLI.
 */
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'node:crypto';

/** A refused path: a symbolic link on the way, or a path that leaves its root. */
export class UnsafePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafePathError';
  }
}

function real(p: string): string | null {
  try { return fs.realpathSync.native(p); } catch { return null; }
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!climbs(rel) && !path.isAbsolute(rel));
}

/** True when a relative path leaves its base (`..` or `../x`); a NAME that starts with two dots (`..purpose.tmp`) does not. */
function climbs(rel: string): boolean {
  return rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../');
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

/**
 * The first segment of `<root>/<rel>` (root-relative, forward slashes) that is
 * a symbolic link, the target included; null when none is. The root itself is
 * not a segment: it is used as its real path. A segment that does not exist
 * ends the walk (nothing below it exists either).
 */
export function linkOnPath(rootDir: string, rel: string): string | null {
  const rootReal = real(rootDir);
  if (!rootReal) return null;
  const abs = path.resolve(rootReal, rel);
  const parts = path.relative(rootReal, abs).split(path.sep).filter(Boolean);
  let at = rootReal;
  for (let i = 0; i < parts.length; i++) {
    at = path.join(at, parts[i]);
    let st: fs.Stats;
    try { st = fs.lstatSync(at); } catch { return null; }
    if (st.isSymbolicLink()) return parts.slice(0, i + 1).join('/');
  }
  return null;
}

/**
 * Why `<root>/<rel>` may not be written, appended to or removed, or null when
 * it may: outside the root, or a symbolic link at some segment.
 */
export function unsafeReason(rootDir: string, rel: string): string | null {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 2000 || rel.includes('\0') || path.isAbsolute(rel)) return `${String(rel).slice(0, 80)} is not a path under the root`;
  const rootReal = real(rootDir);
  if (!rootReal) return 'the root folder does not exist';
  if (!isInside(path.resolve(rootReal, rel), rootReal)) return `${rel} climbs out of the root`;
  const link = linkOnPath(rootDir, rel);
  if (link) return `${link} is a symbolic link`;
  if (!boundedPath(rootDir, rel)) return `${rel} resolves outside the root`;
  return null;
}

function checked(rootDir: string, rel: string): string {
  const why = unsafeReason(rootDir, rel);
  if (why) throw new UnsafePathError(`${why}: nothing was written`);
  return boundedPath(rootDir, rel) as string;
}

/** Make `<root>/<rel>` a folder (and its parents), refusing a symbolic link at any segment. Returns the absolute path. */
export function safeMkdir(rootDir: string, rel: string): string {
  const abs = checked(rootDir, rel);
  fs.mkdirSync(abs, { recursive: true });
  // A segment may have been swapped for a link while the folders were made: look again.
  checked(rootDir, rel);
  return abs;
}

/**
 * Write `data` to `<root>/<rel>`: a temp file created with `wx` beside it,
 * then a rename. Refuses (UnsafePathError, nothing written) a path that
 * leaves the root and a symbolic link at the target or any folder between
 * the root and it. Returns the absolute path.
 */
export function atomicWrite(rootDir: string, rel: string, data: string | Uint8Array, opts: { mode?: number } = {}): string {
  const abs = checked(rootDir, rel);
  const parentRel = path.relative(real(rootDir) as string, path.dirname(abs));
  if (parentRel !== '') safeMkdir(rootDir, parentRel);
  checked(rootDir, rel);
  const tmp = `${abs}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { ...(typeof data === 'string' ? { encoding: 'utf8' as const } : {}), flag: 'wx', ...(opts.mode !== undefined ? { mode: opts.mode } : {}) });
    fs.renameSync(tmp, abs);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* never made */ }
    throw err;
  }
  return abs;
}

/** Append `text` to `<root>/<rel>` (creating it), with atomicWrite's refusals. The file is opened with O_NOFOLLOW where the platform has it. */
export function safeAppend(rootDir: string, rel: string, text: string, opts: { mode?: number } = {}): string {
  const abs = checked(rootDir, rel);
  const parentRel = path.relative(real(rootDir) as string, path.dirname(abs));
  if (parentRel !== '') safeMkdir(rootDir, parentRel);
  checked(rootDir, rel);
  const noFollow = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
  const fd = fs.openSync(abs, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | noFollow, opts.mode ?? 0o644);
  try {
    fs.writeSync(fd, text);
  } finally {
    fs.closeSync(fd);
  }
  return abs;
}

/**
 * Remove the regular file `<root>/<rel>`. False, removing nothing, when the
 * path is refused, is not there, or is anything but a regular file (a folder
 * and a symbolic link are never removed here).
 */
export function safeRemoveFile(rootDir: string, rel: string): boolean {
  if (unsafeReason(rootDir, rel)) return false;
  const abs = boundedPath(rootDir, rel);
  if (!abs) return false;
  try {
    if (!fs.lstatSync(abs).isFile()) return false;
    fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * The regular files below `<root>/<rel>`, as paths relative to that folder
 * (forward slashes). Uses `lstat` semantics: a symbolic link is neither
 * listed nor entered, whatever it points at. `keep` filters by file name.
 * Empty when the folder is refused or absent. Bounded by `max` entries.
 */
export function listRegularFiles(rootDir: string, rel: string, keep: (name: string) => boolean = () => true, max = 200_000): string[] {
  if (unsafeReason(rootDir, rel)) return [];
  const base = boundedPath(rootDir, rel);
  if (!base) return [];
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      if (out.length >= max) return;
      const sub = prefix ? `${prefix}/${d.name}` : d.name;
      // Dirent types come from the entry itself (lstat semantics): a link is isSymbolicLink(), never isDirectory().
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) walk(path.join(dir, d.name), sub);
      else if (d.isFile() && keep(d.name)) out.push(sub);
    }
  };
  walk(base, '');
  return out;
}

/** `absFile` as a path relative to `rootDir`, for the functions above; null when it is not under it (compared as written, then by real path of the root). */
export function relUnder(rootDir: string, absFile: string): string | null {
  const root = path.resolve(rootDir);
  const file = path.resolve(absFile);
  let rel = path.relative(root, file);
  if (climbs(rel) || path.isAbsolute(rel)) {
    const rootReal = real(root);
    if (!rootReal) return null;
    rel = path.relative(rootReal, file);
    if (climbs(rel) || path.isAbsolute(rel)) return null;
  }
  return rel === '' ? null : rel;
}

/** atomicWrite for a caller that holds an absolute path: `absFile` must be under `rootDir`. */
export function atomicWriteAt(rootDir: string, absFile: string, data: string | Uint8Array, opts: { mode?: number } = {}): string {
  const rel = relUnder(rootDir, absFile);
  if (!rel) throw new UnsafePathError(`${path.basename(absFile)} is not under the root it was to be written in: nothing was written`);
  return atomicWrite(rootDir, rel, data, opts);
}

/** safeAppend for a caller that holds an absolute path. */
export function safeAppendAt(rootDir: string, absFile: string, text: string, opts: { mode?: number } = {}): string {
  const rel = relUnder(rootDir, absFile);
  if (!rel) throw new UnsafePathError(`${path.basename(absFile)} is not under the root it was to be appended in: nothing was written`);
  return safeAppend(rootDir, rel, text, opts);
}

/**
 * The folder the link checks start from for a Paradigm state file known only
 * by its absolute path: the parent of the LAST `.paradigm` segment on the path
 * (`<root>` for `<root>/.paradigm/events/x`, the home folder for
 * `~/.paradigm/projects/<id>/x`), else the parent of the last `paradigm`
 * segment (the OS state folder of the machine home), else the file's own
 * folder (then only the file itself is checked). Everything from that folder
 * down to the file is refused when it is a symbolic link.
 */
export function stateBaseOf(absFile: string): string {
  const abs = path.resolve(absFile);
  const parts = abs.split(path.sep);
  let at = parts.lastIndexOf('.paradigm');
  if (at < 1) at = parts.lastIndexOf('paradigm');
  if (at < 1 || at >= parts.length - 1) return path.dirname(abs);
  return parts.slice(0, at).join(path.sep) || path.sep;
}

function baseFor(absFile: string, rootDir?: string): string {
  const base = rootDir && relUnder(rootDir, absFile) ? path.resolve(rootDir) : stateBaseOf(absFile);
  // The folders ABOVE the base are the person's own (a home folder, an OS state folder): made when missing.
  if (!real(base)) fs.mkdirSync(base, { recursive: true });
  return base;
}

/**
 * Write a Paradigm state file known by its absolute path: atomicWrite below
 * stateBaseOf (or below `opts.root` when the file is under it). `exclusive`
 * refuses a file that is already there (EEXIST), as `flag: 'wx'` did.
 * The replacement for a raw `fs.writeFileSync` on any path under a project's
 * `.paradigm`, the user home or the machine home.
 */
export function writeStateFile(absFile: string, data: string | Uint8Array, opts: { root?: string; mode?: number; exclusive?: boolean } = {}): string {
  const base = baseFor(absFile, opts.root);
  if (opts.exclusive) {
    let there = true;
    try { fs.lstatSync(path.resolve(absFile)); } catch { there = false; }
    if (there) throw Object.assign(new Error(`EEXIST: file already exists, ${path.basename(absFile)}`), { code: 'EEXIST' });
  }
  return atomicWriteAt(base, absFile, data, opts.mode !== undefined ? { mode: opts.mode } : {});
}

/** Append to a Paradigm state file known by its absolute path: safeAppend below stateBaseOf (or `opts.root`). The replacement for a raw `fs.appendFileSync`. */
export function appendStateFile(absFile: string, text: string, opts: { root?: string; mode?: number } = {}): string {
  return safeAppendAt(baseFor(absFile, opts.root), absFile, text, opts.mode !== undefined ? { mode: opts.mode } : {});
}

/** Remove a Paradigm state file known by its absolute path (a regular file only; never a link, never a folder). */
export function removeStateFile(absFile: string, opts: { root?: string } = {}): boolean {
  const base = opts.root && relUnder(opts.root, absFile) ? path.resolve(opts.root) : stateBaseOf(absFile);
  const rel = relUnder(base, absFile);
  return rel ? safeRemoveFile(base, rel) : false;
}

/** `{ base, rel }` for an absolute path: below `opts.root` when it is under it, else below stateBaseOf. Null when it is neither. */
function split(absPath: string, rootDir?: string): { base: string; rel: string } | null {
  const base = rootDir && relUnder(rootDir, absPath) ? path.resolve(rootDir) : stateBaseOf(absPath);
  const rel = relUnder(base, absPath);
  return rel ? { base, rel } : null;
}

/**
 * Make a folder known by its absolute path (and its parents), refusing a
 * symbolic link at any segment below `opts.root` (or stateBaseOf). The
 * replacement for a raw `fs.mkdirSync(dir, { recursive: true })`. `mode`
 * applies to the folders this call makes.
 */
export function safeMkdirAt(absDir: string, opts: { root?: string; mode?: number } = {}): string {
  const base = baseFor(absDir, opts.root);
  const rel = relUnder(base, absDir);
  // The base itself (a project root, a home folder): there already, nothing to check below it.
  if (!rel) return path.resolve(absDir);
  const abs = checked(base, rel);
  fs.mkdirSync(abs, { recursive: true, ...(opts.mode !== undefined ? { mode: opts.mode } : {}) });
  checked(base, rel);
  return abs;
}

/**
 * Rename `absFrom` to `absTo`. Both ends go through the link checks (below
 * `opts.root`, or each below its own stateBaseOf): a symbolic link at either
 * end, or at a folder on the way to either, refuses the rename
 * (UnsafePathError, nothing moved). The destination's folder is made when
 * missing. The replacement for a raw `fs.renameSync`.
 */
export function safeRename(absFrom: string, absTo: string, opts: { root?: string } = {}): void {
  const from = split(absFrom, opts.root);
  const to = split(absTo, opts.root);
  if (!from || !to) throw new UnsafePathError(`${path.basename(absFrom)} or ${path.basename(absTo)} is not under the folder it was to be renamed in: nothing was moved`);
  baseFor(absTo, opts.root);
  const src = checked(from.base, from.rel);
  const dst = checked(to.base, to.rel);
  const parentRel = path.relative(real(to.base) as string, path.dirname(dst));
  if (parentRel !== '') safeMkdir(to.base, parentRel);
  checked(to.base, to.rel);
  fs.renameSync(src, dst);
}

/**
 * Remove the folder `absDir` and everything in it, or (`emptyOnly`) only when
 * it is empty. Never through a link: a symbolic link at the folder or at any
 * segment between the base and it refuses (false, nothing removed), a folder
 * that is not under `opts.root` (or is the root itself) is refused, and a
 * link found INSIDE the folder is unlinked, never followed. A regular file at
 * the path is removed as safeRemoveFile would. The replacement for a raw
 * `fs.rmSync(dir, { recursive: true })` and `fs.rmdirSync`.
 */
export function safeRemoveDir(absDir: string, opts: { root?: string; emptyOnly?: boolean } = {}): boolean {
  if (opts.root && !relUnder(opts.root, absDir)) return false;
  const at = split(absDir, opts.root);
  if (!at) return false;
  if (unsafeReason(at.base, at.rel)) return false;
  const abs = boundedPath(at.base, at.rel);
  if (!abs) return false;
  let st: fs.Stats;
  try { st = fs.lstatSync(abs); } catch { return false; }
  if (st.isSymbolicLink()) return false;
  if (!st.isDirectory()) {
    try { fs.unlinkSync(abs); return true; } catch { return false; }
  }
  if (opts.emptyOnly) {
    try { fs.rmdirSync(abs); return true; } catch { return false; }
  }
  const walk = (dir: string): void => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      // Dirent types are the entry's own (lstat): a link is unlinked, whatever it points at.
      if (d.isDirectory() && !d.isSymbolicLink()) walk(p);
      else fs.unlinkSync(p);
    }
    fs.rmdirSync(dir);
  };
  try {
    walk(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copy the regular file `absFrom` to `absTo`. Refuses (UnsafePathError,
 * nothing written) a source that is a symbolic link or is reached through one
 * below its base, anything but a regular file, and a destination writeStateFile
 * would refuse. The bytes are read from a descriptor opened with O_NOFOLLOW
 * where the platform has it. The replacement for a raw `fs.copyFileSync`.
 */
export function safeCopyFile(absFrom: string, absTo: string, opts: { root?: string; fromRoot?: string; mode?: number } = {}): string {
  const from = split(absFrom, opts.fromRoot ?? opts.root);
  if (!from) throw new UnsafePathError(`${path.basename(absFrom)} is not under the folder it was to be copied from: nothing was written`);
  const src = checked(from.base, from.rel);
  const noFollow = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
  let data: Buffer;
  const fd = fs.openSync(src, fs.constants.O_RDONLY | noFollow);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new UnsafePathError(`${path.basename(absFrom)} is not a regular file: nothing was written`);
    data = fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return writeStateFile(absTo, data, { ...(opts.root ? { root: opts.root } : {}), ...(opts.mode !== undefined ? { mode: opts.mode } : {}) });
}

/**
 * Remove the symbolic link at `absLink` itself (never what it points at).
 * False, removing nothing, when the path is not a link, or a folder between
 * the base and it is one. For the sweeps that clear links a clone brought.
 */
export function safeRemoveLink(absLink: string, opts: { root?: string } = {}): boolean {
  const at = split(absLink, opts.root);
  if (!at) return false;
  const parentRel = path.dirname(at.rel);
  if (parentRel !== '.' && unsafeReason(at.base, parentRel)) return false;
  const abs = path.join(real(at.base) ?? path.resolve(at.base), at.rel);
  try {
    if (!fs.lstatSync(abs).isSymbolicLink()) return false;
    fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Replace the content of the file at `absFile` in place, for a caller that
 * has already resolved the path to its real form (the providers' write
 * guard): the file is opened with O_NOFOLLOW where the platform has it, must
 * be a regular file with ONE link (a hard link to a file elsewhere is
 * refused), and is truncated only after that is known. Parents are made.
 */
export function replaceRegularFile(absFile: string, content: string, opts: { mode?: number } = {}): void {
  safeMkdirAt(path.dirname(absFile));
  const { O_WRONLY, O_CREAT } = fs.constants;
  const noFollow = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
  const fd = fs.openSync(absFile, O_WRONLY | O_CREAT | noFollow, opts.mode ?? 0o644);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink > 1) {
      throw new UnsafePathError('write_file refused: the target is not a regular file with a single link');
    }
    fs.ftruncateSync(fd, 0);
    fs.writeSync(fd, content);
  } finally {
    fs.closeSync(fd);
  }
}

const TEMP_NAME = /\.\d+\.[0-9a-f]{8}\.tmp$/;

/**
 * Remove the temp files an interrupted atomicWrite left below `<root>/<rel>`
 * (`<name>.<pid>.<8 hex>.tmp`, regular files only, found without following a
 * link) once they are older than `maxAgeMs` (a day). Returns how many.
 */
export function sweepStaleTemps(rootDir: string, rel: string, opts: { maxAgeMs?: number; now?: number; max?: number } = {}): number {
  const maxAge = opts.maxAgeMs ?? 24 * 3600 * 1000;
  const now = opts.now ?? Date.now();
  let removed = 0;
  for (const name of listRegularFiles(rootDir, rel, (n) => TEMP_NAME.test(n), opts.max ?? 50_000)) {
    const sub = `${rel}/${name}`;
    try {
      const abs = boundedPath(rootDir, sub);
      if (!abs || now - fs.lstatSync(abs).mtimeMs < maxAge) continue;
      if (safeRemoveFile(rootDir, sub)) removed++;
    } catch { /* gone already */ }
  }
  return removed;
}
