/**
 * #session-state: where the state that judges agents lives (Paradigm 9.0,
 * review H5).
 *
 * The files that decide whether an agent's return is credited, whether the
 * Stop hook holds, and what the coordinator is told used to sit in
 * `<root>/.paradigm/.sessions/`, inside the workspace: any agent that may
 * write a file there could mark its own work as checked, or queue a line that
 * the harness then printed to the coordinator under its own heading. They now
 * live outside the workspace, in the per-repo machine home, in one folder per
 * session:
 *
 *   <machine home keyed by the root's real-path hash>/sessions/<session>/
 *     pending                 lines for the coordinator (the relay)
 *     claims-failed           failed receipt claims the Stop hook holds on
 *     orchestrated            a team agent was delegated to and credited
 *     blockers                open blockers of the session
 *     start-briefed           `<run> <agent type> <chars> <key>` per file of a start brief
 *     start-bound             `<run> <agent id> <agent type>`
 *     start-bind.<run>        the claim that binds a run once
 *     start.<tool_use_id>     the claim that answers a launch once
 *     start.<run>.block       the start brief waiting for SubagentStart (one JSON-escaped line)
 *     <run>.items             what a run's start brief handed out
 *     <agent id>.async        a background launch whose return is not in yet
 *     <agent id>.receipt      the state receipt ingest left for a run
 *     <agent id>.claims       the claims check's record of a run
 *     stop-fp                 the last violation set a Stop blocked on (a copy written ahead turns a block into an advisory)
 *     receipt-in.<pid>        a hook payload on its way to `paradigm internal receipt-ingest`
 *     receipt-out.<pid>       the CLI's answer on its way back to the hook (both removed when the hook returns)
 *     cursor-stop-loop        the Cursor Stop hook's retry counter (in `nosid`: Cursor gives no session id)
 *   <same machine home>/sessions/orchestrated    the marker of a caller with no session id
 *   <same machine home>/sessions/solo-declared   the mark `paradigm solo` leaves (expires by age)
 *
 * What stays in `.paradigm/.sessions/` and why: `relay-status` and
 * `upkeep-status` are count caches whose one reader (the SessionStart hook)
 * accepts digits only, at most six, and prints nothing else from them; they
 * decide no verdict (a forged count prints one line that names a command, a
 * removed one prints nothing). The Read channel's lists, the edit ledger and
 * the once-markers stay too: they record what a session read and wrote.
 *
 * The folder is keyed by the hash of the root's REAL PATH (pathIdSegment),
 * never by an id the repository supplies. Files of these names left in
 * `.paradigm/.sessions/` by an earlier build are ignored (the 7-day sweep
 * removes them).
 *
 * The shell hooks find the folder without starting a process: SessionStart
 * asks `paradigm internal state-dir` once and keeps the answer in
 *   <$PARADIGM_LEARNING_HOME, else $HOME/.paradigm>/state-at<root path>/at
 * (`_pm_state_dir` in paradigm-resolve.sh), a path built from the root with
 * parameter expansion alone.
 *
 * What this does and does not do: an agent with a shell can still find the
 * machine home. The point is that permission to write in the workspace is no
 * longer enough to change this state, and that nothing a model writes is
 * printed under a harness heading (the relay prints fixed shapes only).
 */
import * as fs from 'fs';
import * as path from 'path';
import { machineHomeByPath, type PathForOptions } from './learning-stores.js';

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
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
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
    fs.writeFileSync(mark, '', 'utf8');
    for (const name of names.slice(0, 5000)) {
      if (!ID.test(name)) continue;
      const dir = path.join(base, name);
      try {
        const st = fs.lstatSync(dir);
        if (!st.isDirectory() || now - st.mtimeMs < SWEEP_DAYS * 24 * 3600 * 1000) continue;
        // a folder's mtime moves when a file is added or removed; look at the files too
        const newest = Math.max(st.mtimeMs, ...fs.readdirSync(dir).slice(0, 500).map((f) => { try { return fs.lstatSync(path.join(dir, f)).mtimeMs; } catch { return 0; } }));
        if (now - newest < SWEEP_DAYS * 24 * 3600 * 1000) continue;
        fs.rmSync(dir, { recursive: true, force: true });
        removed++;
      } catch { /* next */ }
    }
  } catch { /* no home: nothing to sweep */ }
  return removed;
}

/** The names that moved, as they followed `<session>.` in `.paradigm/.sessions/` before 9.0. */
const MOVED = /^(?:pending|claims-failed|claims-held|claims-waived|orchestrated|blockers|stop-fp|start-briefed|start-bound|start-bind\.r-[0-9a-f]{8}|start\.[A-Za-z0-9_-]+(?:\.block)?|r-[0-9a-f]{8}\.items|[A-Za-z0-9_-]+\.(?:async|receipt))$/;

/**
 * Where a file that used to be `.paradigm/.sessions/<session>.<rest>` is now:
 * in the session's machine-home folder when `<rest>` is one of the names that
 * judge agents, else where it was (the Read channel's lists, the edit ledger
 * and the once-markers stay in the workspace). The one statement of which
 * names moved; the tests address session files through it.
 */
/** Split a pre-9.0 session file name: `{ session, rest, moved }`; `moved` when `<rest>` is a name that judges agents. */
export function legacySessionName(legacyName: string): { session: string; rest: string; moved: boolean } {
  const dot = legacyName.indexOf('.');
  const session = dot > 0 ? legacyName.slice(0, dot) : '';
  const rest = dot > 0 ? legacyName.slice(dot + 1) : '';
  return { session, rest, moved: session !== '' && ID.test(session) && MOVED.test(rest) };
}

export function sessionFileByLegacyName(rootDir: string, legacyName: string, opts: PathForOptions = {}): string {
  const dot = legacyName.indexOf('.');
  const sid = dot > 0 ? legacyName.slice(0, dot) : '';
  const rest = dot > 0 ? legacyName.slice(dot + 1) : '';
  if (sid && ID.test(sid) && MOVED.test(rest)) return sessionStateFile(path.resolve(rootDir), sid, rest, opts);
  return path.join(path.resolve(rootDir), '.paradigm', '.sessions', legacyName);
}
