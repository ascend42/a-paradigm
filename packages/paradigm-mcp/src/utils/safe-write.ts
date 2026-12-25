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
import * as os from 'os';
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
 * then a rename. `mode`, when given, is the exact mode of the result (set on
 * the temp file before the rename). Refuses (UnsafePathError, nothing written) a path that
 * leaves the root and a symbolic link at the target or any folder between
 * the root and it. Returns the absolute path.
 */
export function atomicWrite(rootDir: string, rel: string, data: string | Uint8Array, opts: { mode?: number; exclusive?: boolean } = {}): string {
  const abs = checked(rootDir, rel);
  const parentRel = path.relative(real(rootDir) as string, path.dirname(abs));
  if (parentRel !== '') safeMkdir(rootDir, parentRel);
  checked(rootDir, rel);
  const tmp = `${abs}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', opts.mode ?? 0o666);
    try {
      fs.writeFileSync(fd, data, typeof data === 'string' ? { encoding: 'utf8' as const } : {});
      // An asked-for mode is set on the temp file's own descriptor (the umask does not narrow it), before
      // the rename: a mode is never applied to a final path, which could have become a link.
      if (opts.mode !== undefined) fs.fchmodSync(fd, opts.mode);
    } finally {
      fs.closeSync(fd);
    }
    if (opts.exclusive) placeExclusive(tmp, abs);
    else fs.renameSync(tmp, abs);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* never made */ }
    throw err;
  }
  return abs;
}

/**
 * Put the finished temp file at `abs` only when nothing is there (L7 of the
 * third look). A hard link is the test and the placement in one step: it
 * fails with EEXIST when any entry, a symbolic link included, has the name,
 * and it never replaces one, so two writers racing for a name cannot both
 * win and the loser overwrites nothing. Where the file system has no hard
 * links (EPERM, ENOTSUP, ENOSYS, EOPNOTSUPP, EXDEV, EMLINK: some FAT and
 * network mounts), it falls back to looking (lstat) and then renaming, which
 * leaves a small window between the two.
 */
function placeExclusive(tmp: string, abs: string): void {
  try {
    fs.linkSync(tmp, abs);
    fs.unlinkSync(tmp);
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? '';
    if (!['EPERM', 'ENOTSUP', 'ENOSYS', 'EOPNOTSUPP', 'EXDEV', 'EMLINK'].includes(code)) throw err;
  }
  let there = true;
  try { fs.lstatSync(abs); } catch { there = false; }
  if (there) throw Object.assign(new Error(`EEXIST: file already exists, ${path.basename(abs)}`), { code: 'EEXIST' });
  fs.renameSync(tmp, abs);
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
export function atomicWriteAt(rootDir: string, absFile: string, data: string | Uint8Array, opts: { mode?: number; exclusive?: boolean } = {}): string {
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

/** What every refusal says when a home turns out to be inside a project (the writer here, #session-state's brief index, the hooks). */
export const NO_HOME_OUTSIDE_PROJECT = 'there is no machine home outside the project (no home directory, or a learning home configured inside the project)';

/** `dir` by real path: the real path of its deepest folder that exists, with what does not exist yet below it. */
function realOrDeepest(dir: string): string {
  let at = path.resolve(dir);
  const rest: string[] = [];
  for (;;) {
    const r = real(at);
    if (r) return path.join(r, ...rest);
    const up = path.dirname(at);
    if (up === at) return path.resolve(dir);
    rest.unshift(path.basename(at));
    at = up;
  }
}

function userHomeReal(): string | null {
  try {
    const h = os.homedir();
    return h && path.isAbsolute(h) ? realOrDeepest(h) : null;
  } catch {
    return null;
  }
}

/** A folder that is a project's: it holds a `.git` (a folder, or a worktree's file) or a `.paradigm/config.yaml`. */
function holdsProject(dir: string): boolean {
  try { fs.lstatSync(path.join(dir, '.git')); return true; } catch { /* no .git */ }
  return holdsParadigmConfig(dir);
}

/** A Paradigm project at `dir`: its own `.paradigm/config.yaml` (a regular file). */
function holdsParadigmConfig(dir: string): boolean {
  try { return fs.lstatSync(path.join(dir, '.paradigm', 'config.yaml')).isFile(); } catch { return false; }
}

/**
 * The project a home folder lies in, or null when it lies in none. THE one
 * judgment of "this home is inside a project" (fifth security check, I), made
 * by the three places that need it: `paradigmHomes` here (a rootless write),
 * `machineHomeOrNull` in #session-state (the state that judges agents) and
 * `assertHomePlacement` in #learning-stores (user and machine data). The
 * hooks make the same test in shell (`_pm_home_in_project`, paradigm-resolve.sh).
 *
 *   - With `root`: `home` is inside that root, as written or by real path.
 *   - A home from `$PARADIGM_LEARNING_HOME` (it, or a folder below it): the
 *     learning home's REAL path holds a `.paradigm/config.yaml` (a Paradigm
 *     project at its own top), or an ANCESTOR of it BELOW the user's home
 *     (all the way up when it is not under the user's home) holds a `.git`
 *     or a `.paradigm/config.yaml`. The top of a repository with a `.git` and
 *     no config is a home (9.0.1: people keep one in git for backup). A learning home is set once in a shell
 *     profile and then holds every project's state; pointed into a
 *     repository, that state would be the repository's to ship and to write.
 *
 * The default homes (`~/.paradigm`, the OS state folder) are never walked:
 * a person may keep `~/.paradigm` in git. The user's home folder itself is
 * never the project (dotfiles in git do not make every folder a project).
 */
export function homeInsideProject(home: string, root?: string, learningHome?: string): string | null {
  const abs = path.resolve(home);
  if (root) {
    const r = path.resolve(root);
    if (isInside(abs, r) || isInside(realOrDeepest(abs), realOrDeepest(r))) return r;
  }
  // `learningHome`: a caller that was handed the learning home (PathForOptions) passes it; else the environment's.
  const override = learningHome ?? process.env.PARADIGM_LEARNING_HOME;
  if (!override || !path.isAbsolute(override)) return null;
  const learning = path.resolve(override);
  const learningReal = realOrDeepest(learning);
  if (!isInside(abs, learning) && !isInside(realOrDeepest(abs), learningReal)) return null;
  const stop = userHomeReal();
  const underUserHome = stop !== null && learningReal !== stop && isInside(learningReal, stop);
  for (let at = learningReal; ; at = path.dirname(at)) {
    if (underUserHome && at === stop) return null;
    if (at === learningReal ? holdsParadigmConfig(at) : holdsProject(at)) return at;
    if (path.dirname(at) === at) return null;
  }
}

/**
 * The person's own Paradigm home folders, the only places a write may go with
 * no `root` given: `$PARADIGM_LEARNING_HOME` (when absolute), `~/.paradigm`,
 * and the OS state folder the machine home lives in (macOS
 * `~/Library/Application Support/paradigm/state`, Linux `$XDG_STATE_HOME/
 * paradigm` or `~/.local/state/paradigm`, Windows `%LOCALAPPDATA%\paradigm\
 * state`). Read at call time, so a changed HOME is honoured. A learning home
 * that lies inside a project (homeInsideProject) is NOT a home: a rootless
 * write there is refused.
 */
export function paradigmHomes(): string[] {
  const out: string[] = [...HOMES_AT_START];
  const env = process.env;
  if (env.PARADIGM_LEARNING_HOME && path.isAbsolute(env.PARADIGM_LEARNING_HOME) && !homeInsideProject(env.PARADIGM_LEARNING_HOME)) out.push(path.resolve(env.PARADIGM_LEARNING_HOME));
  let home = '';
  try { home = os.homedir(); } catch { /* no home: only the override applies */ }
  if (home && path.isAbsolute(home)) {
    out.push(path.join(home, '.paradigm'));
    if (process.platform === 'darwin') out.push(path.join(home, 'Library', 'Application Support', 'paradigm', 'state'));
    else if (process.platform === 'win32') out.push(path.join(env.LOCALAPPDATA && path.isAbsolute(env.LOCALAPPDATA) ? env.LOCALAPPDATA : path.join(home, 'AppData', 'Local'), 'paradigm', 'state'));
    else out.push(path.join(env.XDG_STATE_HOME && path.isAbsolute(env.XDG_STATE_HOME) ? env.XDG_STATE_HOME : path.join(home, '.local', 'state'), 'paradigm'));
  } else if (process.platform === 'win32' && env.LOCALAPPDATA && path.isAbsolute(env.LOCALAPPDATA)) {
    out.push(path.join(env.LOCALAPPDATA, 'paradigm', 'state'));
  }
  return out;
}

/** The homes as this process started with them: a module that built its paths at load time still names its own home. */
const HOMES_AT_START: string[] = [];
HOMES_AT_START.push(...paradigmHomes());

/**
 * The Paradigm home folder `absFile` is in (or is), or null when it is in
 * none. That folder is the base the link checks start from, and it is used by
 * its real path: a `~/.paradigm` (or `$PARADIGM_LEARNING_HOME`) that is itself
 * a symbolic link, as a person may set up, works, while a link at any segment
 * BELOW it is refused. Nothing is inferred from folder names for any other
 * path: a write under a project is given its root by the caller.
 */
export function stateBaseOf(absFile: string): string | null {
  const abs = path.resolve(absFile);
  for (const home of paradigmHomes()) {
    if (abs === home || relUnder(home, abs)) return home;
    // the path may be written through the real form of a linked home
    const homeReal = real(home);
    if (homeReal && (abs === homeReal || relUnder(homeReal, abs))) return homeReal;
  }
  return null;
}

/** Make a base folder that does not exist yet (a home on first use), through the checked mkdir from its deepest existing parent. */
function ensureBase(base: string): void {
  if (real(base)) return;
  let parent = path.dirname(base);
  while (!real(parent)) {
    const up = path.dirname(parent);
    if (up === parent) throw new UnsafePathError(`${base} has no folder above it that exists: nothing was written`);
    parent = up;
  }
  safeMkdir(parent, path.relative(parent, base));
}

/**
 * The base for a path known by its absolute form: `rootDir` when the path is
 * under it, else the Paradigm home it is in. Null when it is neither: there
 * is then no folder to start the link checks from, and nothing is guessed.
 */
function baseOrNull(absFile: string, rootDir?: string): string | null {
  if (rootDir && (relUnder(rootDir, absFile) || path.resolve(rootDir) === path.resolve(absFile))) return path.resolve(rootDir);
  return stateBaseOf(absFile);
}

function noBase(absFile: string): UnsafePathError {
  // Under a learning home that is inside a project: said as what it is, in the words the other two judges use.
  if (homeInsideProject(absFile)) return new UnsafePathError(`${path.basename(absFile)}: ${NO_HOME_OUTSIDE_PROJECT}: nothing was written`);
  return new UnsafePathError(`${path.basename(absFile)}: no root was given and the path is outside the Paradigm home (pass { root }): nothing was written`);
}

function baseFor(absFile: string, rootDir?: string): string {
  const base = baseOrNull(absFile, rootDir);
  if (!base) throw noBase(absFile);
  // The folders ABOVE the base are the person's own (a home folder, an OS state folder): made when missing.
  ensureBase(base);
  return base;
}

/** For the removers, which answer false for a refused path: in a test run a missing root is a programming error and throws. */
function baseForRemoval(absPath: string, rootDir?: string): string | null {
  const base = baseOrNull(absPath, rootDir);
  // A path outside the root the caller gave is a refusal (false). No root at all is the caller's mistake.
  if (!base && !rootDir && (process.env.VITEST || process.env.NODE_ENV === 'test')) throw noBase(absPath);
  return base;
}

/**
 * Write a file known by its absolute path: atomicWrite below `opts.root`,
 * which is REQUIRED for a path under a project (the project root), or below
 * the Paradigm home the path is in when no root is given (stateBaseOf). A
 * path that is under neither is refused (UnsafePathError). `exclusive`
 * refuses a file that is already there (EEXIST), as `flag: 'wx'` did.
 * The replacement for a raw `fs.writeFileSync`.
 */
export function writeStateFile(absFile: string, data: string | Uint8Array, opts: { root?: string; mode?: number; exclusive?: boolean } = {}): string {
  if (opts.exclusive) {
    // The cheap answer first (a taken name is the common case for a writer trying ids in turn); the
    // placement below is what decides, in one step.
    let there = true;
    try { fs.lstatSync(path.resolve(absFile)); } catch { there = false; }
    if (there) throw Object.assign(new Error(`EEXIST: file already exists, ${path.basename(absFile)}`), { code: 'EEXIST' });
  }
  const base = baseFor(absFile, opts.root);
  return atomicWriteAt(base, absFile, data, { ...(opts.mode !== undefined ? { mode: opts.mode } : {}), ...(opts.exclusive ? { exclusive: true } : {}) });
}

/** Append to a file known by its absolute path: safeAppend below `opts.root` (required under a project) or the Paradigm home it is in. The replacement for a raw `fs.appendFileSync`. */
export function appendStateFile(absFile: string, text: string, opts: { root?: string; mode?: number } = {}): string {
  return safeAppendAt(baseFor(absFile, opts.root), absFile, text, opts.mode !== undefined ? { mode: opts.mode } : {});
}

/** Remove a state file known by its absolute path (a regular file only; never a link, never a folder). False when refused, absent, or under neither `opts.root` nor a Paradigm home. */
export function removeStateFile(absFile: string, opts: { root?: string } = {}): boolean {
  const base = baseForRemoval(absFile, opts.root);
  if (!base) return false;
  const rel = relUnder(base, absFile);
  return rel ? safeRemoveFile(base, rel) : false;
}

/** `{ base, rel }` for an absolute path: below `opts.root` when it is under it, else below the Paradigm home it is in. Null when it is neither. */
function split(absPath: string, rootDir?: string): { base: string; rel: string } | null {
  const base = baseForRemoval(absPath, rootDir);
  if (!base) return null;
  const rel = relUnder(base, absPath);
  return rel ? { base, rel } : null;
}

/**
 * Make a folder known by its absolute path (and its parents), refusing a
 * symbolic link at any segment below `opts.root` (required for a folder
 * under a project) or below the Paradigm home it is in. The replacement for
 * a raw `fs.mkdirSync(dir, { recursive: true })`. `mode`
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
 * that is under neither `opts.root` nor a Paradigm home (or is the base itself) is refused, and a
 * link found INSIDE the folder is unlinked, never followed. A regular file at
 * the path is removed as safeRemoveFile would. The replacement for a raw
 * `fs.rmSync(dir, { recursive: true })` and `fs.rmdirSync`.
 */
export function safeRemoveDir(absDir: string, opts: { root?: string; emptyOnly?: boolean } = {}): boolean {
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
  // L2 (fifth check). Each folder is looked at (lstat, never followed) immediately before it is listed, and
  // must still be the folder that was seen when it was chosen (same device and inode); each child is looked
  // at immediately before it is entered or unlinked, and only a real directory at that moment is entered.
  // A link is unlinked itself, whatever it points at.
  // The window that remains: Node has no openat/unlinkat, so every call names a path, and a process that
  // can write in this tree could swap a folder for a link between the lstat and the call that follows it
  // (microseconds, per entry). The base and every segment above `abs` were checked before the walk; a swap
  // below it would have to win that race to make one unlink or rmdir land in another folder, where rmdir
  // removes only an empty folder and unlink only a name the attacker's own tree also holds.
  const walk = (dir: string, seen: fs.Stats): void => {
    const now = fs.lstatSync(dir);
    if (!now.isDirectory() || now.dev !== seen.dev || now.ino !== seen.ino) throw new UnsafePathError(`${path.basename(dir)} changed while it was being removed: stopped`);
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const child = fs.lstatSync(p);
      if (child.isDirectory()) walk(p, child);
      else fs.unlinkSync(p);
    }
    fs.rmdirSync(dir);
  };
  try {
    walk(abs, st);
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
export function replaceRegularFile(absFile: string, content: string, opts: { root: string; mode?: number }): void {
  // L4: the caller has resolved `absFile` to its real form under `opts.root` (the write guard's working
  // directory). The parents are made through the checked mkdir below that root; the file itself is opened
  // O_NOFOLLOW and must be a regular file with one link, so a swap after the caller's check is refused here.
  safeMkdirAt(path.dirname(absFile), { root: opts.root });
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
