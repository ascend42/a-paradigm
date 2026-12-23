/**
 * #session-state: where the state Paradigm trusts lives (Paradigm 9.0, reviews
 * H5 and N1 to N14).
 *
 * State a hook delivers into a prompt, or reads to decide a verdict, used to
 * sit inside the workspace (`<root>/.paradigm/.sessions/`, `.paradigm/.brief/`):
 * a repository could ship it and an agent could write it. All of it now lives
 * outside the workspace, in the per-repo machine home, keyed by the hash of
 * the root's REAL PATH (pathIdSegment), never by an id the repository supplies:
 *
 *   <machine home>/sessions/<session>/      one folder per session
 *     pending, claims-failed, claims-held, claims-waived, orchestrated,
 *     blockers, stop-fp, start-briefed, start-bound, start-bind.<run>,
 *     start.<tool_use_id>, start.<run>.block, <run>.items,
 *     <agent id>.async | .receipt | .claims, receipt-in.<pid>, receipt-out.<pid>
 *                             the state that judges agents (H5)
 *     touched                 the edit ledger the Stop hook judges by (N5)
 *     started                 the session's start, by mtime
 *     [<agent id>.]briefs, [<agent id>.]bc.<key>, [<agent id>.]nc.<key>,
 *     [<agent id>.]tp.<key>, [<agent id>.]ledger-pushed, [<agent id>.]trap-pushed,
 *     [<agent id>.]trap-briefs, [<agent id>.]bash-baseline, bash-seen, brief-stale
 *                             the Read, edit and shell channels' run state
 *     team-reminded, bypass-recorded, migrate-refresh, migrate-notice,
 *     relay-notice, upkeep-notice, no-state-said      once-markers
 *     notes-in.<pid>, notes-out.<pid>, brief-in.<pid>, slice-out.<pid>
 *                             a hook's payload on its way to the CLI and the
 *                             answer on its way back (made with noclobber, removed)
 *     cursor-stop-loop        the Cursor Stop hook's retry counter (in `nosid`)
 *   <machine home>/sessions/orchestrated    the marker of a caller with no session id
 *   <machine home>/sessions/solo-declared   the mark `paradigm solo` leaves (expires by age)
 *   <machine home>/hooks/                   state of the project, not of one session
 *     relay-status, relay-noticed, upkeep-status, upkeep-noticed,
 *     brief-index-asked, hook-health-warned, learn-paths, learn-path-skips,
 *     lore-recorded, and the once-markers of a caller with no session id
 *
 * What stays in `<root>/.paradigm/` and why: `.habits-blocking` and
 * `.habits-warned` (rewritten or removed by `paradigm compliance-check` on
 * every Stop before the hook reads them, through #safe-write; the hook reads
 * a cleaned, capped line and never a link), `.pending-review` and
 * `.session-started` (the Cursor path's edit list: no session id; its
 * count is advisory in cursor-pretooluse.sh since 9.0 and blocks nothing;
 * written through #safe-write or `_pm_touch_marker`, never through a link),
 * `.migrate-status` (one line, digits and version tokens only are printed),
 * `.memory-last-review` (an mtime). None of them is delivered into a prompt
 * as it is.
 *   <machine home>/brief/                   the compiled brief index (#brief-index)
 *   <machine home>/notes-at                 the note pointer (#note-index)
 *
 * NOTHING under `<root>/.paradigm/.sessions/` or `<root>/.paradigm/.brief/` is
 * read or written by a hook or by the MCP server any more. The 9.0 hooks
 * migration removes Paradigm's own files from the first; reindex removes the
 * second when it is a real folder inside the root.
 *
 * The shell hooks find the machine home without starting a process:
 * SessionStart asks `paradigm internal state-dir` once and keeps the answer in
 *   <$PARADIGM_LEARNING_HOME, else $HOME/.paradigm>/state-at<root path>/.paradigm-state
 * (`_pm_state_dir` in paradigm-resolve.sh; stateLookupFile below is the same
 * derivation), a path built from the root with parameter expansion alone,
 * after the root is put in its one canonical form (canonicalStatePath here,
 * `_pm_canon` there: a Windows root is `/c/x` whichever way it was written). A
 * path segment of the root that begins `.paradigm-state` is filed with one `_`
 * appended, so no root's folder can be another root's lookup file (N11).
 *
 * With no machine home (no home directory, or a learning home configured
 * inside the project) there is no such state: the hooks deliver nothing and
 * hold nothing, and say so once at SessionStart.
 *
 * What this does and does not do: a process running as the user with a shell
 * can still reach the machine home. The point is that permission to write in
 * the workspace, or the power to choose what a clone contains, is no longer
 * enough to change this state.
 */
import * as fs from 'fs';
import * as path from 'path';
import { machineHomeByPath, safeHomeDir, type PathForOptions } from './learning-stores.js';
import { atomicWrite, homeInsideProject } from './safe-write.js';
import { safeMkdirAt, safeRemoveDir, writeStateFile } from './safe-write.js';

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const SWEEP_DAYS = 7;

/** `<machine home by path>/sessions`: the parent of every session's folder. */
export function sessionStateRoot(rootDir: string, opts: PathForOptions = {}): string {
  return path.join(machineHomeByPath(path.resolve(rootDir), opts), 'sessions');
}

/** The folder of one session (`nosid` for a caller with no session id). The id is reduced to the characters a session id may hold. */
export function sessionStateDir(rootDir: string, sessionId: string, opts: PathForOptions = {}): string {
  const sid = ID.test(sessionId) ? sessionId : 'nosid';
  return path.join(sessionStateRoot(rootDir, opts), sid);
}

/** One state file of one session. */
export function sessionStateFile(rootDir: string, sessionId: string, name: string, opts: PathForOptions = {}): string {
  return path.join(sessionStateDir(rootDir, sessionId, opts), name);
}

/** Create the session's folder (owner-only) and return it. Throws when it cannot be made. */
export function ensureSessionStateDir(rootDir: string, sessionId: string, opts: PathForOptions = {}): string {
  const dir = sessionStateDir(rootDir, sessionId, opts);
  safeMkdirAt(dir, { root: rootDir, mode: 0o700 });
  return dir;
}

/** The marker of a caller that has no session id (the MCP server, a delegation without one). Expires by age, as before. */
export function sharedOrchestratedFile(rootDir: string, opts: PathForOptions = {}): string {
  return path.join(sessionStateRoot(rootDir, opts), 'orchestrated');
}

/** The mark `paradigm solo <reason>` leaves: the orchestration gate is satisfied while it is fresh. Beside the session folders, never in the workspace. */
export function soloDeclaredFile(rootDir: string, opts: PathForOptions = {}): string {
  return path.join(sessionStateRoot(rootDir, opts), 'solo-declared');
}

/**
 * Remove session folders untouched for 7 days, at most once a day (the mtime
 * of `<sessions>/.swept`). Never throws; never follows a link.
 */
export function sweepSessionState(rootDir: string, opts: PathForOptions & { now?: Date } = {}): number {
  let removed = 0;
  try {
    const base = sessionStateRoot(rootDir, opts);
    const now = (opts.now ?? new Date()).getTime();
    const mark = path.join(base, '.swept');
    try {
      if (now - fs.statSync(mark).mtimeMs < 24 * 3600 * 1000) return 0;
    } catch { /* never swept */ }
    let names: string[];
    try { names = fs.readdirSync(base); } catch { return 0; }
    writeStateFile(mark, '', { root: rootDir });
    for (const name of names.slice(0, 5000)) {
      if (!ID.test(name)) continue;
      const dir = path.join(base, name);
      try {
        const st = fs.lstatSync(dir);
        if (!st.isDirectory() || now - st.mtimeMs < SWEEP_DAYS * 24 * 3600 * 1000) continue;
        // a folder's mtime moves when a file is added or removed; look at the files too
        const newest = Math.max(st.mtimeMs, ...fs.readdirSync(dir).slice(0, 500).map((f) => { try { return fs.lstatSync(path.join(dir, f)).mtimeMs; } catch { return 0; } }));
        if (now - newest < SWEEP_DAYS * 24 * 3600 * 1000) continue;
        safeRemoveDir(dir, { root: rootDir });
        removed++;
      } catch { /* next */ }
    }
  } catch { /* no home: nothing to sweep */ }
  return removed;
}

/** The real path of a root, forward slashes: the form index headers and the state lookup record, and the hooks compare. */
export function physicalRoot(rootDir: string): string {
  const abs = path.resolve(rootDir);
  try {
    return fs.realpathSync(abs).split(path.sep).join('/');
  } catch {
    return abs.split(path.sep).join('/');
  }
}

/**
 * The per-repo machine home of `rootDir`, or null when there is none to use:
 * no home directory, or a machine home that lies inside the project (a
 * learning home configured under the repository is not outside the
 * workspace). Computes only.
 */
export function machineHomeOrNull(rootDir: string, opts: PathForOptions = {}): string | null {
  try {
    const root = path.resolve(rootDir);
    const home = machineHomeByPath(root, opts);
    if (!path.isAbsolute(home)) return null;
    // One judgment, shared with the writer and the learning stores (#safe-write homeInsideProject): inside this
    // root as written or by real path, or under a learning home that lies inside any project.
    if (homeInsideProject(home, root, opts.learningHome)) return null;
    return home;
  } catch {
    return null;
  }
}

/** Make a machine-home folder owner-only (0700), parents included where they are made here. Returns it. */
export function ensurePrivateDir(dir: string): string {
  safeMkdirAt(dir, { mode: 0o700 });
  try {
    if ((fs.statSync(dir).mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  } catch { /* a file system without modes */ }
  return dir;
}

/** `<machine home>/brief`: the compiled brief index of `rootDir` (#brief-index). Throws when there is no machine home. */
export function machineBriefDir(rootDir: string, opts: PathForOptions = {}): string {
  const home = machineHomeOrNull(rootDir, opts);
  if (!home) throw new Error('no machine home outside the project: the brief index has nowhere to live');
  return path.join(home, 'brief');
}

/** `<machine home>/hooks`: project state the hooks keep that belongs to no one session. */
export function hookStateDir(rootDir: string, opts: PathForOptions = {}): string {
  return path.join(machineHomeByPath(path.resolve(rootDir), opts), 'hooks');
}

const HOOK_STATE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

/** One file of hookStateDir. */
export function hookStateFile(rootDir: string, name: string, opts: PathForOptions = {}): string {
  if (!HOOK_STATE_NAME.test(name)) throw new Error(`not a hook state name: ${name.slice(0, 40)}`);
  return path.join(hookStateDir(rootDir, opts), name);
}

/** Write one hookStateDir file (owner-only folder, temp file then rename, no link followed). False when it cannot be written. */
export function writeHookState(rootDir: string, name: string, data: string, opts: PathForOptions = {}): boolean {
  try {
    if (!machineHomeOrNull(rootDir, opts)) return false;
    const dir = ensurePrivateDir(hookStateDir(rootDir, opts));
    if (!HOOK_STATE_NAME.test(name)) return false;
    atomicWrite(dir, name, data, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/** Read one hookStateDir file; null when it is absent, a link, or there is no machine home. */
export function readHookState(rootDir: string, name: string, opts: PathForOptions = {}): string | null {
  try {
    if (!machineHomeOrNull(rootDir, opts)) return null;
    const file = hookStateFile(rootDir, name, opts);
    if (!fs.lstatSync(file).isFile()) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Where the note pointer of `rootDir` is kept (`<machine home>/notes-at`), or null with no machine home. */
export function notePointerPath(rootDir: string, opts: PathForOptions = {}): string | null {
  const home = machineHomeOrNull(rootDir, opts);
  return home ? path.join(home, 'notes-at') : null;
}

/** Store the note pointer (the version word, the note index folder, the delivery log). False when it cannot be stored. */
export function writeNotePointer(rootDir: string, firstLine: string, noteDir: string, deliveries: string, opts: PathForOptions = {}): boolean {
  const home = machineHomeOrNull(rootDir, opts);
  if (!home) return false;
  const slashes = (p: string): string => p.split(path.sep).join('/');
  ensurePrivateDir(home);
  atomicWrite(home, 'notes-at', `${firstLine}\n${slashes(noteDir)}\n${slashes(deliveries)}\n`, { mode: 0o600 });
  return true;
}

// --- The lookup file the shell hooks read (one derivation, here and in paradigm-resolve.sh) ---

/** The fixed name of the lookup file. No folder of a root is filed under this name (stateLookupSegments). */
export const STATE_LOOKUP_NAME = '.paradigm-state';
export const STATE_LOOKUP_FIRST_LINE = 'paradigm-state 2';

/**
 * The ONE form in which a root or a home is keyed and compared, here and in
 * the shell hooks (`_pm_canon` in paradigm-resolve.sh is the same function; a
 * test feeds both the same strings and holds the answers equal):
 *
 *   - a drive path (`C:\x`, `C:\\x` as JSON doubles it, `C:/x`, `c:/x`) becomes
 *     `/c/x`: forward slashes, the drive letter in lower case and without its
 *     colon. It is the form Git Bash's `pwd` gives, so the root a hook takes
 *     from its cwd (`/c/x`) and the one the CLI or `$CLAUDE_PROJECT_DIR` names
 *     (`C:\x`) are one key and one `root` line. Going the other way (`/c/x` to
 *     `C:/x`) would need to know the platform: `/c/x` is an ordinary folder on
 *     POSIX;
 *   - one trailing slash is dropped;
 *   - anything else is returned as it is: a path that is not a drive path
 *     keeps its backslashes (a name may hold one on POSIX) and its case.
 *
 * A function of the string alone: it reads no file, so an 8.3 short name
 * (`RUNNER~1`) or another spelling of the same folder stays a different
 * string. For the lookup file that is a miss (the hook asks the CLI again),
 * never a wrong answer.
 */
export function canonicalStatePath(p: string): string {
  let out = p;
  if (/^[A-Za-z]:(?:[\\/]|$)/.test(out)) out = `/${out[0]!.toLowerCase()}${out.slice(2).replace(/\\\\?/g, '/')}`;
  if (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

/**
 * A root as the folders below `state-at`, from its canonical form
 * (canonicalStatePath): `/a/b` is `a/b`; `C:/a`, `C:\a` and `/c/a` are `c/a`.
 * The ONE escape: a segment that begins with STATE_LOOKUP_NAME gets `_`
 * appended, so it can never equal the lookup file's name and two different
 * roots never share a folder. Null for a root that cannot be keyed (relative,
 * a UNC path, or holding an empty, `.` or `..` segment or a backslash).
 */
export function stateLookupSegments(root: string): string[] | null {
  const canon = canonicalStatePath(root);
  if (!/^\/./.test(canon)) return null;
  const parts = canon.slice(1).split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\0') || p.includes('\\'))) return null;
  return parts.map((p) => (p.startsWith(STATE_LOOKUP_NAME) ? `${p}_` : p));
}

/** The lookup file of `root` (in any form a hook or the CLI knows it) under `base` (`$PARADIGM_LEARNING_HOME`, else `$HOME/.paradigm`), or null. */
export function stateLookupFile(base: string, root: string): string | null {
  const segs = stateLookupSegments(root.split(path.sep).join('/'));
  return segs ? path.join(base, 'state-at', ...segs, STATE_LOOKUP_NAME) : null;
}

/** The lookup file's content for `root`: what `_pm_state_dir` writes after asking `paradigm internal state-dir`. Line 2 is the root in its canonical form. */
export function stateLookupContent(root: string, sessionsDir: string, realRoot: string): string {
  const slashes = (p: string): string => p.split(path.sep).join('/');
  return `${STATE_LOOKUP_FIRST_LINE}\nroot ${canonicalStatePath(slashes(root))}\n${slashes(sessionsDir)}\nreal ${slashes(realRoot)}\n`;
}

/** The base folder the lookup files live under for this process: `$PARADIGM_LEARNING_HOME`, else `<home>/.paradigm`. */
export function stateLookupBase(opts: PathForOptions = {}): string {
  return opts.learningHome ?? process.env.PARADIGM_LEARNING_HOME ?? path.join(safeHomeDir(opts), '.paradigm');
}

// --- Pre-9.0 names ---

/** Split a pre-9.0 session file name `<session>.<rest>`: `moved` is true for every name of a real session id (all of them left the workspace). */
export function legacySessionName(legacyName: string): { session: string; rest: string; moved: boolean } {
  const dot = legacyName.indexOf('.');
  const session = dot > 0 ? legacyName.slice(0, dot) : '';
  const rest = dot > 0 ? legacyName.slice(dot + 1) : '';
  return { session, rest, moved: session !== '' && ID.test(session) && rest !== '' };
}

/**
 * Where a file that used to be `.paradigm/.sessions/<name>` is now. A
 * `<session>.<rest>` name is `<rest>` in the session's machine-home folder
 * (`<session>.<agent id>.<kind>` is `<agent id>.<kind>` there); a name with
 * no session (`relay-status`, `learn-paths`, ...) is in hookStateDir. Nothing
 * stays in the workspace. The tests address session files through it.
 */
export function sessionFileByLegacyName(rootDir: string, legacyName: string, opts: PathForOptions = {}): string {
  const { session, rest, moved } = legacySessionName(legacyName);
  if (moved) return sessionStateFile(path.resolve(rootDir), session, rest, opts);
  return hookStateFile(rootDir, legacyName.replace(/^\./, ''), opts);
}
