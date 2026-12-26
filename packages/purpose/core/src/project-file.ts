/**
 * #project-file — the one way a reader opens a file that comes from a project (.purpose files, flows.yaml, portal.yaml,
 * the config, the index database, the file of an anchor, and every other file a check or a reindex reads).
 *
 * A file is read only when:
 *  - its real path (links followed) is inside the real path of the project;
 *  - it is a regular file (looked at before it is opened), opened without following a link and without blocking;
 *  - the opened file itself is regular and is still the file the path names;
 *  - it is no larger than `maxBytes` (PROJECT_FILE_MAX_BYTES unless the reader names another limit).
 * A refused file is never read, so its content is never returned. Each refusal is reported once with its path: to the
 * collector of `collectRefusals` when a check runs inside one (it then says it could not judge), else as a warning.
 *
 * On Windows the same rules hold, reached another way where the system differs:
 *  - no open flag refuses a link (O_NOFOLLOW) or a wait (O_NONBLOCK). A link put in place of the file is caught after the
 *    open, before anything is read. A named pipe has no path inside a folder there, and Node gives the system full paths
 *    (`\\?\`), so a file called NUL or CON is a plain name;
 *  - the open file is compared with a second open of the path, not with lstat: Node may ask Windows in two ways, and the ids
 *    need not agree (isStillNamed);
 *  - one folder has several spellings (letter case, 8.3 short names): realInside compares the system's own names too.
 */
import { AsyncLocalStorage } from 'async_hooks';
import * as fs from 'fs';
import * as path from 'path';

export type ProjectFileRefusalState = 'outside-root' | 'not-regular' | 'too-large' | 'unreadable';
/** A file that was not read: `why` completes a sentence that starts with the path. */
export interface ProjectFileRefusal {
  file: string;
  state: ProjectFileRefusalState;
  why: string;
}
type Refused = { state: ProjectFileRefusalState; why: string };
export type ProjectFile = { state: 'ok'; text: string; real: string } | { state: 'missing' } | Refused;

export interface ProjectFileOptions {
  /** The largest file that is read, in bytes. */
  maxBytes?: number;
}

/** The size limit of one project file, unless the reader names its own. */
export const PROJECT_FILE_MAX_BYTES = 8 * 1024 * 1024;

/** The limit for a file Paradigm itself writes and that grows with the project (the index database, the saved scans). */
export const GENERATED_FILE_MAX_BYTES = 64 * 1024 * 1024;

const refused = (state: ProjectFileRefusalState, why: string): Refused => ({ state, why: `${why}, so it is not read` });
const OUTSIDE = refused('outside-root', 'is outside the project (its real path is not inside it)');
const NOT_REGULAR = refused('not-regular', 'is not a regular file');

// ── Reporting ────────────────────────────────────────────────────────────────

const collector = new AsyncLocalStorage<ProjectFileRefusal[]>();
/** Paths already warned about in this process (bounded), so one refused file is named once and not on every read. */
const warned = new Set<string>();
const WARNED_MAX = 1000;

/** Reports a refused file: to the running collector, else as one warning on stderr. */
export function reportRefusal(refusal: ProjectFileRefusal): void {
  const into = collector.getStore();
  if (into) {
    if (!into.some((r) => r.file === refusal.file)) into.push(refusal);
    return;
  }
  const key = `${refusal.file}\0${refusal.state}`;
  if (warned.has(key)) return;
  if (warned.size >= WARNED_MAX) warned.clear();
  warned.add(key);
  console.warn(`${refusal.file} ${refusal.why}`);
}

/** Runs `fn` and gives, beside its value, every project file that was refused while it ran. */
export async function collectRefusals<T>(fn: (refusals: readonly ProjectFileRefusal[]) => Promise<T>): Promise<{ value: T; refusals: ProjectFileRefusal[] }> {
  const refusals: ProjectFileRefusal[] = [];
  const value = await collector.run(refusals, () => fn(refusals));
  return { value, refusals };
}

/** Thrown by readProjectText and readProjectBytes for a refused file. The message names the path and never the content. */
export class ProjectFileRefusedError extends Error {
  readonly code = 'EPROJECTFILE';
  constructor(readonly refusal: ProjectFileRefusal) {
    super(`${refusal.file} ${refusal.why}`);
    this.name = 'ProjectFileRefusedError';
  }
}

// ── Where a path really is ───────────────────────────────────────────────────

const onWindows = (): boolean => process.platform === 'win32';

/** True when `file` is `folder` or inside it (both as given: resolve links first). Windows paths compare without letter case. */
export function insideFolder(folder: string, file: string, p: Pick<typeof path, 'relative' | 'sep' | 'isAbsolute'> = path): boolean {
  const rel = p.relative(folder, file);
  return !(rel === '..' || rel.startsWith(`..${p.sep}`) || p.isAbsolute(rel));
}

function realPathOf(file: string): { real: string } | { state: 'missing' } | Refused {
  try {
    return { real: fs.realpathSync(path.resolve(file)) };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? { state: 'missing' } : refused('unreadable', `cannot be read (${code ?? 'its path cannot be resolved'})`);
  }
}

/** The real path of a file that is inside the real project (the project may itself be reached through a link). */
function realInside(file: string, rootDir: string): { real: string } | { state: 'missing' } | Refused {
  const at = realPathOf(file);
  if (!('real' in at)) return at;
  const root = realPathOf(rootDir);
  if (!('real' in root)) return refused('unreadable', 'cannot be read (the project folder cannot be resolved)');
  if (insideFolder(root.real, at.real)) return at;
  return (onWindows() ? insideByFullName(root.real, at.real) : null) ?? OUTSIDE;
}

/**
 * Windows: realpathSync follows links but keeps each name as it was written, so a root given by its 8.3 short name
 * (RUNNER~1) and a link target written in full look like two folders. The system's own name of both decides, and the file is
 * given back under the root's spelling. Null when it is outside, or when the system gives no name.
 */
function insideByFullName(root: string, file: string): { real: string } | null {
  try {
    const fullRoot = fs.realpathSync.native(root);
    const fullFile = fs.realpathSync.native(file);
    return insideFolder(fullRoot, fullFile) ? { real: path.join(root, path.relative(fullRoot, fullFile)) } : null;
  } catch {
    return null;
  }
}

/**
 * Where a project file really is, without opening it: its real path when it is a regular file inside the project. For a
 * caller that has its own answer for each state (the drift check); a reader uses openProjectFile, which checks the open file.
 */
export function projectFileState(file: string, rootDir: string): { state: 'found'; file: string } | { state: 'missing' } | { state: 'unreadable' } | { state: 'outside-root' } {
  const at = realInside(file, rootDir);
  if (!('real' in at)) return at.state === 'missing' || at.state === 'outside-root' ? { state: at.state } : { state: 'unreadable' };
  try {
    return fs.statSync(at.real).isFile() ? { state: 'found', file: at.real } : { state: 'unreadable' };
  } catch {
    return { state: 'unreadable' };
  }
}

/**
 * The project to hold a file to when the caller, not the project, chose where the file is (a saved scan kept in the machine
 * home): the project for a path written inside it, null for any other path.
 */
export function projectOf(file: string, rootDir: string): string | null {
  return insideFolder(path.resolve(rootDir), path.resolve(file)) ? rootDir : null;
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** Reads the open file, up to `max` bytes; null when there is more (it grew after its size was checked). */
function readBounded(fd: number, size: number, max: number): Buffer | null {
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const chunk = Buffer.allocUnsafe(Math.min(Math.max(size + 1 - total, 4096), max + 1 - total));
    const n = fs.readSync(fd, chunk, 0, chunk.length, null);
    if (n === 0) return Buffer.concat(chunks, total);
    chunks.push(chunk.subarray(0, n));
    total += n;
    if (total > max) return null;
  }
}

/**
 * True when `real` still names the open file, and is no link. Ids are bigint: a Windows file id does not fit a number.
 * `reopen` (Windows) takes the path's id from a second open of it, so that both ids come from the same system call; lstat may
 * answer from another one, whose volume number need not be equal. A link put there meanwhile fails both ways.
 */
export function isStillNamed(real: string, open: fs.BigIntStats, reopen = onWindows()): boolean {
  let named = fs.lstatSync(real, { bigint: true });
  if (!named.isFile()) return false;
  if (reopen) {
    const fd = fs.openSync(real, fs.constants.O_RDONLY);
    try {
      named = fs.fstatSync(fd, { bigint: true });
    } finally {
      fs.closeSync(fd);
    }
  }
  return named.dev === open.dev && named.ino === open.ino;
}

/** Opens the real path of a file and reads it under the rules above. Containment is the caller's (realInside). */
function readReal(real: string, max: number): { state: 'ok'; bytes: Buffer; real: string } | { state: 'missing' } | Refused {
  const changed = refused('unreadable', 'changed while it was opened');
  let fd: number;
  try {
    // looked at before it is opened: opening a pipe or a device already does something to it
    if (!fs.lstatSync(real).isFile()) return NOT_REGULAR;
    fd = fs.openSync(real, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { state: 'missing' };
    return refused('unreadable', `cannot be read (${code ?? 'it cannot be opened'})`);
  }
  try {
    const st = fs.fstatSync(fd, { bigint: true });
    if (!st.isFile()) return NOT_REGULAR;
    // the open file is the one the path still names, and no folder on the way became a link
    if (!isStillNamed(real, st) || fs.realpathSync(real) !== real) return changed;
    const large = refused('too-large', `is larger than ${max} bytes`);
    if (st.size > max) return large;
    const bytes = readBounded(fd, Number(st.size), max);
    return bytes === null ? large : { state: 'ok', bytes, real };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'ENOENT' ? changed : refused('unreadable', `cannot be read (${code ?? 'the read failed'})`);
  } finally {
    fs.closeSync(fd);
  }
}

/** `rootDir` null: the caller has no project (a file a person named); every rule but containment holds. */
function readChecked(file: string, rootDir: string | null, opts: ProjectFileOptions): { state: 'ok'; bytes: Buffer; real: string } | { state: 'missing' } | Refused {
  const at = rootDir === null ? realPathOf(file) : realInside(file, rootDir);
  const read = 'real' in at ? readReal(at.real, opts.maxBytes ?? PROJECT_FILE_MAX_BYTES) : at;
  if (read.state !== 'ok' && read.state !== 'missing') reportRefusal({ file, state: read.state, why: read.why });
  return read;
}

/**
 * Reads a project file under the rules above. Never throws: a file that is not read is a state, and a refusal is reported.
 * `rootDir` null is for a file a person named that belongs to no project: every rule but containment holds.
 */
export function openProjectFile(file: string, rootDir: string | null, opts: ProjectFileOptions = {}): ProjectFile {
  const read = readChecked(file, rootDir, opts);
  return read.state === 'ok' ? { state: 'ok', text: read.bytes.toString('utf8'), real: read.real } : read;
}

/** The bytes of a project file, for a reader written around fs.readFileSync: throws ENOENT, or ProjectFileRefusedError. */
export function readProjectBytes(file: string, rootDir: string | null, opts: ProjectFileOptions = {}): Buffer {
  const read = readChecked(file, rootDir, opts);
  if (read.state === 'ok') return read.bytes;
  if (read.state === 'missing') throw Object.assign(new Error(`ENOENT: no such file or directory, open '${file}'`), { code: 'ENOENT' });
  throw new ProjectFileRefusedError({ file, state: read.state, why: read.why });
}

/** The text of a project file, for a reader written around fs.readFileSync: throws ENOENT, or ProjectFileRefusedError. */
export function readProjectText(file: string, rootDir: string | null, opts: ProjectFileOptions = {}): string {
  return readProjectBytes(file, rootDir, opts).toString('utf8');
}

/**
 * What a parser that has no dependency on this package needs to read a project's files under the same rules (portal-core
 * takes it as an argument): the reader, and whether a folder may be walked.
 */
export interface ProjectFileAccess {
  read: (file: string) => string;
  /** False for a folder outside the project. `named` true: the project names it, so the refusal is reported. */
  mayWalk: (dir: string, named?: boolean) => boolean;
}
export function projectFileAccess(rootDir: string): ProjectFileAccess {
  return {
    read: (file) => readProjectText(file, rootDir),
    mayWalk: (dir, named = false) => {
      const at = realInside(dir, rootDir);
      if ('real' in at || at.state === 'missing') return true;
      if (named) reportRefusal({ file: dir, state: at.state, why: at.why });
      return false;
    },
  };
}
