/**
 * #brief-trust: how a hook knows the compiled brief index under a project was
 * built on THIS machine for THIS folder, and where that project's compiled
 * notes are, without believing anything the repository says.
 *
 * `paradigm reindex` keeps, in the machine state folder (never in the
 * repository), one small folder per project, named by the project's REAL
 * PATH (not by a repository id: a repository chooses its id, it does not
 * choose where a person cloned it):
 *
 *   <trust base>/<real root as folders>/nonce      line 1: 32 hex characters
 *                                                  line 2: `root <real root>`
 *   <trust base>/<real root as folders>/notes-at   the note pointer: the version
 *                                                  word, the note index folder,
 *                                                  the delivery log
 *
 *   <trust base> = $PARADIGM_LEARNING_HOME/machine/brief-trust when that is set,
 *                  else <OS state dir>/brief-trust (machineStateDir)
 *   <real root as folders> = the real path with its leading `/` dropped
 *                  (`C:/x` becomes `C/x`), so a shell finds it with builtins:
 *                  no hash, no process.
 *
 * The same nonce is line 3 of the index header (`nonce <hex>`). The hooks
 * (`_pm_brief_trust` in paradigm-resolve.sh) deliver from an index only when
 * the two are equal: an index that arrived with a clone has no matching
 * nonce in the machine state folder. The nonce is made once per root and
 * kept, so two builds running side by side agree.
 */
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'node:crypto';
import { machineStateDir, type PathForOptions } from './learning-stores.js';
import { atomicWrite, isInside } from './safe-write.js';
import { log } from './mcp-logger.js';

export const BRIEF_TRUST_FOLDER = 'brief-trust';
export const BRIEF_NONCE = /^[0-9a-f]{32}$/;

/** The real path of a root, forward slashes: the form the index header records and the hooks compare. */
export function physicalRoot(rootDir: string): string {
  const abs = path.resolve(rootDir);
  try {
    return fs.realpathSync(abs).split(path.sep).join('/');
  } catch {
    return abs.split(path.sep).join('/');
  }
}

export function briefTrustBase(opts: PathForOptions = {}): string {
  const override = opts.learningHome ?? process.env.PARADIGM_LEARNING_HOME;
  return override ? path.join(override, 'machine', BRIEF_TRUST_FOLDER) : path.join(machineStateDir(opts), BRIEF_TRUST_FOLDER);
}

/** A real root as the folders below the trust base (`a/b` for `/a/b`, `C/a` for `C:/a`); null for a root it cannot key. */
export function briefTrustKey(physical: string): string | null {
  let rest: string;
  if (/^[A-Za-z]:\//.test(physical)) rest = `${physical[0]}${physical.slice(2)}`;
  else if (physical.startsWith('/')) rest = physical.slice(1);
  else return null;
  const parts = rest.split('/');
  if (parts.length === 0 || parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\0'))) return null;
  return parts.join('/');
}

/**
 * The trust folder of `rootDir`, or null when there is none to use: no home
 * directory, a root that cannot be keyed, or a trust base that lies inside
 * the project (a learning home configured under the repository proves
 * nothing about where the index came from). Computes only.
 */
export function briefTrustDir(rootDir: string, opts: PathForOptions = {}): { base: string; key: string; dir: string } | null {
  try {
    const physical = physicalRoot(rootDir);
    const key = briefTrustKey(physical);
    if (!key) return null;
    const base = briefTrustBase(opts);
    if (isInside(path.resolve(base), path.resolve(physical)) || isInside(physicalRoot(base), physical)) return null;
    return { base, key, dir: path.join(base, ...key.split('/')) };
  } catch {
    return null;
  }
}

/** The nonce kept for `rootDir`, or null when there is none or its record names another root. */
export function readBriefNonce(rootDir: string, opts: PathForOptions = {}): string | null {
  const at = briefTrustDir(rootDir, opts);
  if (!at) return null;
  try {
    const file = path.join(at.dir, 'nonce');
    if (!fs.lstatSync(file).isFile()) return null;
    const [nonce, root] = fs.readFileSync(file, 'utf8').split('\n');
    return BRIEF_NONCE.test(nonce ?? '') && root === `root ${physicalRoot(rootDir)}` ? nonce : null;
  } catch {
    return null;
  }
}

/**
 * The nonce for `rootDir`, made and stored on first use. Null when it cannot
 * be stored (the index is then built without one and the hooks do not
 * deliver from it).
 */
export function ensureBriefNonce(rootDir: string, opts: PathForOptions = {}): string | null {
  const had = readBriefNonce(rootDir, opts);
  if (had) return had;
  const at = briefTrustDir(rootDir, opts);
  if (!at) return null;
  try {
    const nonce = randomBytes(16).toString('hex');
    fs.mkdirSync(at.base, { recursive: true });
    atomicWrite(at.base, `${at.key}/nonce`, `${nonce}\nroot ${physicalRoot(rootDir)}\n`, { mode: 0o600 });
    // Two builds started together: whichever record is on disk now is the one both use.
    return readBriefNonce(rootDir, opts);
  } catch (e) {
    log.component('#brief-trust').warn('The brief index nonce could not be stored; the hooks will not deliver from this index', { error: (e as Error)?.message ?? String(e) });
    return null;
  }
}

/** Store the note pointer (the note index folder and the delivery log) beside the nonce. False when it cannot be stored. */
export function writeNotePointer(rootDir: string, firstLine: string, noteDir: string, deliveries: string, opts: PathForOptions = {}): boolean {
  const at = briefTrustDir(rootDir, opts);
  if (!at) return false;
  const slashes = (p: string): string => p.split(path.sep).join('/');
  fs.mkdirSync(at.base, { recursive: true });
  atomicWrite(at.base, `${at.key}/notes-at`, `${firstLine}\n${slashes(noteDir)}\n${slashes(deliveries)}\n`, { mode: 0o600 });
  return true;
}

/** Where the note pointer of `rootDir` is kept, or null (briefTrustDir). */
export function notePointerPath(rootDir: string, opts: PathForOptions = {}): string | null {
  const at = briefTrustDir(rootDir, opts);
  return at ? path.join(at.dir, 'notes-at') : null;
}

export type BriefTrust = { trusted: true } | { trusted: false; why: string };

/**
 * Whether the index under `rootDir` is one the hooks deliver from: none of
 * `.paradigm`, `.paradigm/.brief`, `.paradigm/.brief/f` is a symbolic link,
 * the header names this real root, and its nonce is the one kept for this
 * root in the machine state folder. The rule `_pm_brief_trust` applies in shell.
 */
export function briefIndexTrust(rootDir: string, opts: PathForOptions = {}): BriefTrust {
  const root = path.resolve(rootDir);
  for (const rel of ['.paradigm', '.paradigm/.brief', '.paradigm/.brief/f', '.paradigm/.brief/index']) {
    try {
      if (fs.lstatSync(path.join(root, ...rel.split('/'))).isSymbolicLink()) return { trusted: false, why: `${rel} is a symbolic link` };
    } catch {
      return { trusted: false, why: `${rel} is not there` };
    }
  }
  let lines: string[];
  try {
    lines = fs.readFileSync(path.join(root, '.paradigm', '.brief', 'index'), 'utf8').slice(0, 8192).split('\n');
  } catch {
    return { trusted: false, why: 'the index header cannot be read' };
  }
  if (lines[1] !== `root ${physicalRoot(root)}`) return { trusted: false, why: 'the index was built for another folder' };
  const nonce = /^nonce ([0-9a-f]{32})$/.exec(lines[2] ?? '')?.[1];
  if (!nonce) return { trusted: false, why: 'the index header has no nonce (built by an older version, or not built here)' };
  if (readBriefNonce(root, opts) !== nonce) return { trusted: false, why: 'the index was not built on this machine for this folder' };
  return { trusted: true };
}
