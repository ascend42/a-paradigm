/**
 * repoIdOf — the stable id a repository's user-home and machine-home learning
 * stores are keyed by (scoped learning S0/S2, TD-2026-10-28-820).
 *
 *   1. `.gnomon/project.yaml` `repoId:` when present (gnomon's regex), read
 *      from the root, else from the same folder of the main checkout, AND
 *      registered for this real path in the user home (see "The registry of
 *      supplied ids" below: a repository cannot choose its stores alone);
 *   2. else `path:` + the first 16 hex chars of sha256 of the realpath of the
 *      MAIN CHECKOUT (S2): `git rev-parse --path-format=absolute
 *      --git-common-dir`, whose parent is the main checkout; git older than
 *      2.31 prints the relative form. A project in a subfolder keeps its
 *      prefix (`<main>/<show-prefix>`), so two projects in one repository
 *      never share an id. Every linked worktree therefore shares its main
 *      checkout's id. Outside git (or a bare / submodule layout) the realpath
 *      of the root itself is hashed.
 *
 * NEVER the root commit: template repositories and forks share one, so two
 * unrelated clones would pool their learning.
 *
 * PARITY with gnomon's `repoIdOf` (a-gnomon, packages/gnomon/src/kernel/
 * supervisor/local-session.ts): for a plain checkout (not a linked worktree) the two give
 * the same id, because realpath(main checkout)/prefix is realpath(root).
 * Gnomon does not resolve worktrees yet and plans a root-commit fallback
 * (local-session.ts:536); paradigm deliberately does not follow it (see the
 * S2 PR note for the Gnomon owner). The pinned @a-company/gnomon does not
 * export the function, so the algorithm is copied; it publishes its contract
 * in `@a-company/gnomon/seam.json` (pattern, fallback, test vectors), and the
 * parity test fails if the plain-checkout behaviour drifts from it.
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { writeStateFile } from './safe-write.js';
import { gitEnv, gitRead } from './safe-git.js';
import { canonicalStatePath } from './session-state.js';
import { readProjectText } from '@a-company/purpose-core';

export const GNOMON_REPO_ID = /^repoId:\s*['"]?([A-Za-z0-9._:/-]{1,128})['"]?\s*$/m;

/** The project a repository's learning is recorded under. Never throws. */
export function repoIdOf(root: string): string {
  return resolveRepoId(root).id;
}

function realOr(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/** Main-checkout lookups, per resolved root, for the life of the process. */
const _mainCheckoutCache = new Map<string, string | null>();

/** Test hook: forget cached git lookups (a test that moves or re-inits a repo). */
export function resetRepoIdCache(): void {
  _mainCheckoutCache.clear();
  _standingCache.clear();
}

/** git rev-parse in `cwd`, with any inherited GIT_DIR / GIT_WORK_TREE dropped (git hooks set them). */
function revParse(cwd: string, args: string[]): string | null {
  // Read-only, in whatever folder was opened: no pager, no fsmonitor program or hooks folder from the repository's config (#safe-git).
  const env = gitEnv({ ...process.env });
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_PREFIX;
  try {
    return gitRead(['rev-parse', ...args], {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: false,
    });
  } catch {
    return null;
  }
}

/**
 * The folder in the MAIN checkout that corresponds to `root`: realpath of the
 * main checkout plus the root's prefix inside its repository. Null outside
 * git, or when the common dir is not `<main>/.git` (bare repo, submodule).
 */
export function mainCheckoutPathOf(root: string): string | null {
  const r = path.resolve(root);
  if (_mainCheckoutCache.has(r)) return _mainCheckoutCache.get(r)!;
  let out = revParse(r, ['--path-format=absolute', '--git-common-dir', '--show-prefix']);
  if (out === null) out = revParse(r, ['--git-common-dir', '--show-prefix']);
  let result: string | null = null;
  if (out !== null) {
    let lines = out.split(/\r?\n/);
    // git < 2.31 echoes the unknown --path-format=absolute back as its first line.
    if (lines[0]?.startsWith('--')) lines = lines.slice(1);
    const commonRaw = (lines[0] ?? '').trim();
    const prefix = (lines[1] ?? '').trim().replace(/\/+$/, '');
    if (commonRaw) {
      const common = path.resolve(r, commonRaw);
      // git's answer alone is not believed (M2): a `.git/commondir` a clone or an extracted archive
      // brought can name any repository on this machine. The files are read here.
      if (path.basename(common) === '.git' && isCheckoutOf(topOf(r, prefix), common)) {
        const main = realOr(path.dirname(common));
        result = prefix ? path.join(main, ...prefix.split('/')) : main;
      }
    }
  }
  _mainCheckoutCache.set(r, result);
  return result;
}

/** The top of the checkout `root` is in: `root` with the `prefix` git reported taken off its end (real path). */
function topOf(root: string, prefix: string): string {
  let top = realOr(root);
  for (const _seg of prefix ? prefix.split('/').filter(Boolean) : []) top = path.dirname(top);
  return top;
}

/**
 * True when the checkout at `top` belongs to the repository whose common dir
 * is `common`, by the repository's own files:
 *   - `top/.git` is a real folder and IS `common` (the main worktree), or
 *   - `top/.git` is a file, and some `<common>/worktrees/<name>/gitdir` names
 *     that very file (a linked worktree `git worktree add` registered).
 * Anything else (a `.git` folder with a `commondir` pointing elsewhere, a
 * `.git` file claiming a worktree entry that names another path) is not.
 */
function isCheckoutOf(top: string, common: string): boolean {
  const dotGit = path.join(top, '.git');
  let st: fs.Stats;
  try { st = fs.lstatSync(dotGit); } catch { return false; }
  const commonReal = realOr(common);
  if (st.isDirectory()) return realOr(dotGit) === commonReal;
  if (!st.isFile()) return false;
  let names: string[];
  try { names = fs.readdirSync(path.join(commonReal, 'worktrees')); } catch { return false; }
  const mine = realOr(dotGit);
  for (const name of names.slice(0, 2000)) {
    try {
      const said = fs.readFileSync(path.join(commonReal, 'worktrees', name, 'gitdir'), 'utf8').trim();
      if (said && realOr(path.resolve(path.join(commonReal, 'worktrees', name), said)) === mine) return true;
    } catch { /* not a worktree entry */ }
  }
  return false;
}

function readGnomonRepoId(dir: string): string | null {
  try {
    const m = GNOMON_REPO_ID.exec(readProjectText(path.join(dir, '.gnomon', 'project.yaml'), dir));
    return m ? m[1]! : null;
  } catch {
    return null;
  }
}

/**
 * The names the user home and the machine home use for their own folders and
 * files. A repository-supplied id is never allowed to equal one (compared
 * without case, and after the same character replacement `repoIdSegment`
 * does), whatever prefix the segment later gets: such an id is treated as not
 * supplied, so the path hash is used. The list is the fixed folders a store
 * segment sits beside or under (`<home>/machine`, `<home>/projects`,
 * `<home>/state-at`, `<state>/brief-trust`, `<machine home>/sessions`) and
 * nothing wider: an ordinary project name must keep the id Gnomon computes.
 * Add a name here when a new fixed child of either home is introduced.
 */
export const RESERVED_REPO_IDS: readonly string[] = ['machine', 'sessions', 'state-at', 'brief-trust', 'projects'];

/** True when a supplied id is one of the fixed names (or is only dots), so it must not name a store. */
export function isReservedRepoId(id: string): boolean {
  if (/^\.+$/.test(id)) return true;
  const flat = id.replace(/[^A-Za-z0-9._-]/g, '-').toLowerCase();
  const bare = flat.replace(/^[-.]+|[-.]+$/g, '');
  return RESERVED_REPO_IDS.includes(flat) || RESERVED_REPO_IDS.includes(bare);
}

/** The id a repository supplies in `.gnomon/project.yaml` (its own, else its main checkout's), or null. A reserved name counts as none. */
function suppliedRepoId(root: string, main: string | null): string | null {
  const id = readGnomonRepoId(root) ?? (main ? readGnomonRepoId(main) : null);
  return id !== null && isReservedRepoId(id) ? null : id;
}

/** The real path a repository's stores are keyed by: the main checkout's folder for this root, else the root. */
function realKeyPath(root: string, main: string | null): string {
  return main ?? realOr(root);
}

const pathHash = (real: string): string => createHash('sha256').update(real).digest('hex').slice(0, 16);

/**
 * `h-<16 hex>` of the root's real path: the segment nothing in the repository
 * can choose. Session state that judges agents (#session-state) is keyed by
 * it always, whatever id the repository supplies.
 *
 * The path is hashed in its canonical form (9.0.1): `realpathSync.native`
 * (long names, real case) then canonicalStatePath, so one folder reached by an
 * 8.3 short name or another letter case keeps one machine home. An ordinary
 * POSIX path hashes to the same value as in 9.0.0 (see pathIdSegmentCandidates).
 */
export function pathIdSegment(root: string): string {
  return pathIdSegmentCandidates(root)[0]!;
}

/**
 * The segments a root's machine home may be filed under, the canonical one
 * first, then the 9.0.0 one (`fs.realpathSync`, hashed as written). They are
 * equal on macOS and Linux for an ordinary path; on Windows they can differ.
 * machineHomeByPath uses the first that exists, so a home written under 9.0.0
 * is still found and nothing is stranded.
 */
export function pathIdSegmentCandidates(root: string): string[] {
  const r = path.resolve(root);
  const keyPath = mainCheckoutPathOf(r) ?? r;
  const canonical = canonicalStatePath(realNativeOr(keyPath));
  const legacy = realOr(keyPath);
  const out = [`h-${pathHash(canonical)}`];
  const old = `h-${pathHash(legacy)}`;
  if (old !== out[0]) out.push(old);
  return out;
}

/** realpathSync.native, else the path as given. Never throws. */
function realNativeOr(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}

// --- The registry of supplied ids (Paradigm 9.0, review H4) -----------------
//
// A repository can write any `repoId` into `.gnomon/project.yaml`, and the id
// names the folders its private and learning stores live in. So a supplied id
// alone never selects a store. `<learning home>/repo-ids.json` (the user home,
// outside every repository) records, per supplied id, the real paths that may
// use it:
//   - an id no path has presented before, and for which NO store exists yet,
//     is registered to the first path that presents it (`via: first`);
//   - an id whose store folder (`g-<id>`) already exists and that no path is
//     registered for is NOT adopted by whoever presents it first (N3: a clone
//     naming an existing project's id, opened before that project's first 9.0
//     run, took its stores). That path is keyed by its path hash until a
//     person runs `paradigm repo-id confirm`; the project that wrote the
//     store confirms once after the upgrade;
//   - a path NOT in the list that presents a known id is keyed by its path
//     hash, for every store, until a person runs `paradigm repo-id confirm`
//     at a terminal (`via: confirmed`);
//   - when the registry cannot be read or written, the path hash is used.

export interface RepoIdRegistryPath { path: string; via: 'first' | 'confirmed'; at: string }
export interface RepoIdRegistry { version: 1; ids: Record<string, { paths: RepoIdRegistryPath[] }> }

/** The registry file. Null with no home directory. */
export function repoIdRegistryFile(): string | null {
  const override = process.env.PARADIGM_LEARNING_HOME;
  if (override && path.isAbsolute(override)) return path.join(override, 'repo-ids.json');
  try {
    const h = os.homedir();
    return h && path.isAbsolute(h) ? path.join(h, '.paradigm', 'repo-ids.json') : null;
  } catch {
    return null;
  }
}

/**
 * The registry's id map: an object with NO prototype (L1 of the fourth check).
 * An id is a name a repository supplies, and `constructor`, `toString` or
 * `__proto__` are names like any other: on a plain object a lookup for one
 * finds Object's own member (a function, with no `paths`), which crashed the
 * standing check and could have let a second folder in.
 */
function emptyIds(): RepoIdRegistry['ids'] {
  return Object.create(null) as RepoIdRegistry['ids'];
}

/** Read strictly (a file on disk): ids of the supplied shape, absolute paths, a closed `via`. Null when unreadable; empty when absent. */
export function readRepoIdRegistry(file: string | null = repoIdRegistryFile()): RepoIdRegistry | null {
  if (!file) return null;
  let raw: string;
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return null;
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { version: 1, ids: emptyIds() } : null;
  }
  try {
    const parsed = JSON.parse(raw) as { ids?: unknown };
    const out: RepoIdRegistry = { version: 1, ids: emptyIds() };
    const ids = parsed && typeof parsed.ids === 'object' && parsed.ids && !Array.isArray(parsed.ids) ? (parsed.ids as Record<string, unknown>) : {};
    for (const [id, v] of Object.entries(ids)) {
      if (!/^[A-Za-z0-9._:/-]{1,128}$/.test(id)) continue;
      const paths: RepoIdRegistryPath[] = [];
      const list = (v as { paths?: unknown } | null)?.paths;
      for (const p of Array.isArray(list) ? list.slice(0, 200) : []) {
        const o = (p ?? {}) as Record<string, unknown>;
        if (typeof o.path !== 'string' || !path.isAbsolute(o.path) || o.path.length > 4096) continue;
        paths.push({ path: o.path, via: o.via === 'confirmed' ? 'confirmed' : 'first', at: typeof o.at === 'string' ? o.at.slice(0, 40) : '' });
      }
      out.ids[id] = { paths };
    }
    return out;
  } catch {
    return null;
  }
}

function writeRepoIdRegistry(file: string, reg: RepoIdRegistry): boolean {
  try {
    // The user home: a temp file made with `wx`, then a rename, and no symbolic link followed (#safe-write).
    writeStateFile(file, `${JSON.stringify(reg, null, 2)}\n`, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

export interface RepoIdStanding {
  /** The id `.gnomon/project.yaml` supplies, or null. */
  supplied: string | null;
  /** The real path the stores of this root are keyed by. */
  realPath: string;
  /** `path:<16 hex>` of that path. */
  pathId: string;
  /**
   * none         no supplied id: the path hash is the id
   * registered   this path may use the supplied id
   * unconfirmed  the supplied id is known for other paths only, or a store written under it already exists and no
   *              path is registered for it: the path hash is used until a person confirms
   * unavailable  the registry cannot be read or written: the path hash is used
   */
  state: 'none' | 'registered' | 'unconfirmed' | 'unavailable';
  /** The other paths registered for the supplied id. */
  otherPaths: string[];
  /** True when `unconfirmed` because a store under the id already exists that no registered path claims. */
  storeExists?: boolean;
}

/** The store segment of a supplied id (`g-<id>`, sanitised as repoIdSegment does). */
export function suppliedIdSegment(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9._-]/g, '-');
  return safe === id ? `g-${id}` : `g-${safe}-${createHash('sha256').update(id).digest('hex').slice(0, 8)}`;
}

/** The folders that hold per-repo stores: `<learning home>/projects` and `/machine`, else `~/.paradigm/projects` and the OS state folders. */
function storeParents(): string[] {
  const override = process.env.PARADIGM_LEARNING_HOME;
  if (override && path.isAbsolute(override)) return [path.join(override, 'projects'), path.join(override, 'machine')];
  const out: string[] = [];
  try {
    const h = os.homedir();
    if (h && path.isAbsolute(h)) {
      out.push(path.join(h, '.paradigm', 'projects'), path.join(h, 'Library', 'Application Support', 'paradigm', 'state'), path.join(h, '.local', 'state', 'paradigm'), path.join(h, 'AppData', 'Local', 'paradigm', 'state'));
    }
  } catch { /* no home */ }
  if (process.env.XDG_STATE_HOME && path.isAbsolute(process.env.XDG_STATE_HOME)) out.push(path.join(process.env.XDG_STATE_HOME, 'paradigm'));
  if (process.env.LOCALAPPDATA && path.isAbsolute(process.env.LOCALAPPDATA)) out.push(path.join(process.env.LOCALAPPDATA, 'paradigm', 'state'));
  return out;
}

/**
 * True when a store folder written under the supplied id exists (and holds
 * something). Names are compared folded to lower case (L2): on a file system
 * that folds case, `g-ABC` and `g-abc` are one folder, so an id that differs
 * from a known one only by case is the same id here.
 */
export function storeExistsFor(supplied: string): boolean {
  const seg = suppliedIdSegment(supplied).toLowerCase();
  return storeParents().some((p) => {
    try {
      return fs.readdirSync(p).some((name) => {
        if (name.toLowerCase() !== seg) return false;
        try { return fs.readdirSync(path.join(p, name)).length > 0; } catch { return false; }
      });
    } catch { return false; }
  });
}

/**
 * The key of `supplied` in the registry: the key already there that equals it
 * when both are folded to lower case, else `supplied` itself (L2). Two ids
 * that differ only by case never get two rows.
 */
export function registryKeyOf(reg: { ids: Record<string, unknown> }, supplied: string): string {
  if (Object.prototype.hasOwnProperty.call(reg.ids, supplied)) return supplied;
  const folded = supplied.toLowerCase();
  return Object.keys(reg.ids).find((k) => k.toLowerCase() === folded) ?? supplied;
}

/** The `g-<id>` store folders in the user home that no registered path claims (doctor). Never throws. */
export function unclaimedStores(): string[] {
  const reg = readRepoIdRegistry();
  const claimed = new Set(Object.entries(reg?.ids ?? {}).filter(([, e]) => e.paths.length > 0).map(([id]) => suppliedIdSegment(id)));
  const found = new Set<string>();
  for (const p of storeParents()) {
    try {
      for (const name of fs.readdirSync(p).slice(0, 5000)) if (name.startsWith('g-') && !claimed.has(name)) found.add(name);
    } catch { /* not there */ }
  }
  return [...found].sort();
}

/** Remove a real path from every id of the registry (`paradigm repo-id forget <path>`, at a terminal). Returns the ids it was removed from; null when the registry cannot be written. */
export function forgetRepoIdPath(target: string): string[] | null {
  const file = repoIdRegistryFile();
  const reg = readRepoIdRegistry(file);
  if (!reg || !file) return null;
  const want = new Set([path.resolve(target), realOr(path.resolve(target))]);
  const from: string[] = [];
  for (const [id, entry] of Object.entries(reg.ids)) {
    const kept = entry.paths.filter((p) => !want.has(p.path));
    if (kept.length !== entry.paths.length) {
      from.push(id);
      if (kept.length === 0) delete reg.ids[id];
      else entry.paths = kept;
    }
  }
  if (from.length > 0 && !writeRepoIdRegistry(file, reg)) return null;
  _standingCache.clear();
  return from;
}

const _standingCache = new Map<string, RepoIdStanding>();

/** Where this root stands with the id it supplies. Registers a never-seen id to this path. Never throws. */
export function repoIdStanding(root: string): RepoIdStanding {
  const r = path.resolve(root);
  const file = repoIdRegistryFile();
  const main = mainCheckoutPathOf(r);
  // Read on every call (one small file): the id a repository supplies can
  // change under a long-lived process, and so can the registry (a person runs
  // `paradigm repo-id confirm` in another process). A cached answer is reused
  // only while both are what they were.
  const supplied = suppliedRepoId(r, main);
  let regStamp = '';
  if (supplied && file) {
    try {
      const st = fs.statSync(file);
      regStamp = `${st.mtimeMs}:${st.size}`;
    } catch { /* absent or unreadable: decided below */ }
  }
  const cacheKey = `${r}\0${file ?? ''}\0${supplied ?? ''}\0${regStamp}`;
  const cached = _standingCache.get(cacheKey);
  if (cached) return cached;
  const realPath = realKeyPath(r, main);
  const base = { supplied, realPath, pathId: `path:${pathHash(realPath)}` };
  let out: RepoIdStanding;
  if (!supplied) {
    out = { ...base, state: 'none', otherPaths: [] };
  } else {
    const reg = readRepoIdRegistry(file);
    if (!reg || !file) {
      out = { ...base, state: 'unavailable', otherPaths: [] };
    } else {
      const key = registryKeyOf(reg, supplied);
      const entry = reg.ids[key];
      if ((!entry || entry.paths.length === 0) && storeExistsFor(supplied)) {
        // A store under this id is already there and nobody is registered for it: not adopted by the first path to present the id (N3).
        out = { ...base, state: 'unconfirmed', otherPaths: [], storeExists: true };
      } else if (!entry || entry.paths.length === 0) {
        reg.ids[key] = { paths: [{ path: realPath, via: 'first', at: new Date().toISOString() }] };
        out = { ...base, state: writeRepoIdRegistry(file, reg) ? 'registered' : 'unavailable', otherPaths: [] };
      } else if (entry.paths.some((p) => p.path === realPath)) {
        out = { ...base, state: 'registered', otherPaths: entry.paths.filter((p) => p.path !== realPath).map((p) => p.path) };
      } else {
        out = { ...base, state: 'unconfirmed', otherPaths: entry.paths.map((p) => p.path) };
      }
    }
  }
  // A first registration has just rewritten the registry: the next call re-reads it under the new stamp.
  if (_standingCache.size > 500) _standingCache.clear();
  _standingCache.set(cacheKey, out);
  return out;
}

/**
 * Record that this root's real path may use the id it supplies. The caller
 * (`paradigm repo-id confirm`) has checked that a person is at a terminal;
 * nothing else calls this. False when there is no supplied id or the registry
 * cannot be written.
 */
export function confirmRepoId(root: string, now: Date = new Date()): boolean {
  const r = path.resolve(root);
  const main = mainCheckoutPathOf(r);
  const supplied = suppliedRepoId(r, main);
  const file = repoIdRegistryFile();
  if (!supplied || !file) return false;
  const reg = readRepoIdRegistry(file);
  if (!reg) return false;
  const realPath = realKeyPath(r, main);
  const entry = (reg.ids[registryKeyOf(reg, supplied)] ??= { paths: [] });
  const known = entry.paths.find((p) => p.path === realPath);
  if (known) known.via = 'confirmed';
  else entry.paths.push({ path: realPath, via: 'confirmed', at: now.toISOString() });
  const ok = writeRepoIdRegistry(file, reg);
  _standingCache.clear();
  return ok;
}

/** repoIdOf plus where the id came from (a registered gnomon project.yaml id, or the path hash). */
function resolveRepoId(root: string): { id: string; source: 'gnomon' | 'hash' } {
  const s = repoIdStanding(root);
  if (s.supplied && s.state === 'registered') return { id: s.supplied, source: 'gnomon' };
  return { id: s.pathId, source: 'hash' };
}

/**
 * The repo id as one filesystem-safe path segment, prefixed by its source so
 * two sources can never collide (review F7):
 *   `h-<16 hex>`  — the path-hash fallback
 *   `g-<id>`      — a gnomon project.yaml repoId; when sanitising changed it
 *                   (Windows forbids `:`, ids may hold `/`), `-<8 hex>` of the
 *                   raw id is appended so `a/b` and `a-b` stay distinct.
 */
export function repoIdSegment(root: string): string {
  const { id, source } = resolveRepoId(root);
  if (source === 'hash') return `h-${id.slice('path:'.length)}`;
  return suppliedIdSegment(id);
}

export interface RepoIdDoctorRow { name: string; status: 'ok' | 'warn' | 'info'; message: string; fix?: string }

/**
 * One doctor row, only when the repository supplies an id: which store key is
 * in use and why. `warn` while a supplied id waits for a person (the stores
 * are keyed by the path hash until then, so nothing is shared with the other
 * paths that use the id). Paths are shown: this row is for the person at the
 * terminal, and names folders on their own machine.
 */
export function repoIdDoctorRows(root: string): RepoIdDoctorRow[] {
  return [...repoIdOwnRows(root), ...unclaimedStoreRows()];
}

/** One row when stores written under a supplied id exist that no registered folder claims: nothing reads them until a person confirms the folder they belong to. */
function unclaimedStoreRows(): RepoIdDoctorRow[] {
  const stores = unclaimedStores();
  if (stores.length === 0) return [];
  const shown = stores.slice(0, 3).map((n) => n.replace(/[^A-Za-z0-9._-]/g, '?')).join(', ');
  return [{
    name: 'repo id stores',
    status: 'warn',
    message: `${stores.length} store${stores.length === 1 ? '' : 's'} written under a supplied id that no registered folder claims (${shown}${stores.length > 3 ? ', ...' : ''}). No folder reads them`,
    fix: 'In the project a store belongs to, a person runs at a terminal: paradigm repo-id confirm',
  }];
}

function repoIdOwnRows(root: string): RepoIdDoctorRow[] {
  const s = repoIdStanding(root);
  if (!s.supplied) return [];
  const id = s.supplied.replace(/[^A-Za-z0-9._:/-]/g, '?');
  if (s.state === 'registered') {
    return [{ name: 'repo id', status: 'ok', message: `${id} (from .gnomon/project.yaml), registered for this folder${s.otherPaths.length > 0 ? ` and ${s.otherPaths.length} other${s.otherPaths.length === 1 ? '' : 's'}` : ''}` }];
  }
  if (s.state === 'unconfirmed' && s.storeExists) {
    return [{
      name: 'repo id',
      status: 'warn',
      message: `.gnomon/project.yaml supplies the id ${id}. Stores written under that id already exist on this machine and no folder is registered for it, so this folder is keyed by its own path (${s.pathId}) and reads none of them`,
      fix: 'If those stores are this project\'s (written before 9.0), a person runs at a terminal: paradigm repo-id confirm',
    }];
  }
  if (s.state === 'unconfirmed') {
    return [{
      name: 'repo id',
      status: 'warn',
      message: `.gnomon/project.yaml supplies the id ${id}, which ${s.otherPaths.length === 1 ? 'another folder' : `${s.otherPaths.length} other folders`} on this machine already use${s.otherPaths.length === 1 ? 's' : ''} (${s.otherPaths.slice(0, 2).join(', ')}). Until a person confirms it, this folder's private and learning stores are keyed by its own path (${s.pathId}), so it shares nothing with them`,
      fix: 'If this is the same project (a second clone, a moved folder), a person runs at a terminal: paradigm repo-id confirm',
    }];
  }
  return [{ name: 'repo id', status: 'warn', message: `.gnomon/project.yaml supplies the id ${id}, and the registry of ids in your home could not be read or written, so the stores are keyed by this folder's path (${s.pathId})`, fix: 'Check that ~/.paradigm/repo-ids.json is a readable, writable file' }];
}
