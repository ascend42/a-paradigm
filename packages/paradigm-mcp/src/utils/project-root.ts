/**
 * #project-root: the one rule for "is this folder a Paradigm project".
 *
 * A project root holds a `.paradigm/` folder AND is not the user's home.
 * `~/.paradigm` is the machine home (agents, notebooks, sessions, score); its
 * presence does not make `~` a project. The same goes for an ancestor of the
 * home, and for `~/.paradigm` itself or anything inside it.
 *
 * Why it matters: the MCP server walks up from where it was started to find
 * the project. Started in a folder with no `.paradigm/` under the home, the
 * walk used to stop at `~` and treat the home as the project: it rotated
 * `~/.paradigm/session-breadcrumbs.json` over `.prev.json` and wrote session
 * files there. With no project root, project-scoped writes are skipped; they
 * are never redirected to the home.
 *
 * Everything that resolves a root by walking up or by fallback uses this
 * module: resolveProjectRoot (global-store.ts), the session tracker's
 * setRootDir, and the server's start-up check. The hooks' shell resolver
 * (_pm_project_root in paradigm-resolve.sh) applies the same rule. No imports
 * beyond node's, so anything can load it.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

function real(p: string): string {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync.native(abs);
  } catch {
    return abs;
  }
}

function sameOrInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** The user's home folder, or null when the platform gives none. */
function homeDir(): string | null {
  try {
    const h = os.homedir();
    return h && path.isAbsolute(h) ? real(h) : null;
  } catch {
    return null;
  }
}

/**
 * Whether `dir` is the user's home, an ancestor of it, `~/.paradigm`, or a
 * folder inside `~/.paradigm`. None of these is ever a project root.
 */
export function isUserHomeDir(dir: string): boolean {
  const home = homeDir();
  if (!home) return false;
  const d = real(dir);
  if (sameOrInside(home, d)) return true; // the home itself, or a folder the home sits in
  return sameOrInside(d, path.join(home, '.paradigm'));
}

/** Whether `dir` is a Paradigm project root: it holds `.paradigm/` and is not the home. */
export function isProjectRoot(dir: string): boolean {
  try {
    if (!fs.statSync(path.join(dir, '.paradigm')).isDirectory()) return false;
  } catch {
    return false;
  }
  return !isUserHomeDir(dir);
}

/** The nearest project root at or above `start`, or null. The home and its ancestors are passed over. */
export function findProjectRoot(start: string): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (isProjectRoot(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
