/**
 * Session facts for the habit evaluator (#habits-session-context).
 *
 * The Stop path (`paradigm compliance-check --trigger on-stop`) and `paradigm
 * habits check` run in a fresh CLI process: they hold no session. The Stop
 * hook names it (PARADIGM_SESSION_ID); `habits check` finds it with
 * identifySession. This reads what the session left on disk and says, per
 * fact, whether it is known:
 *
 *   - files:  uncommitted tracked changes plus untracked files. With a session
 *             (PARADIGM_SESSION_ID, set by the Stop hook) only those in the
 *             session's Write/Edit ledger or modified since it started.
 *   - tools:  the MCP server's breadcrumbs (.paradigm/session-breadcrumbs.json),
 *             calls made since the session started. Known only with a session
 *             start; marked incomplete when the 50-entry cap may have dropped
 *             calls made in the session.
 *   - lore:   an entry file under .paradigm/lore/entries written since the
 *             session started. Without a session start: true when an
 *             uncommitted entry exists, otherwise not known.
 *
 * Never guesses: a fact that cannot be read is left undefined, and the
 * evaluator answers `unknown` for the habits that need it.
 */

import * as fs from 'fs';
import { gitRead } from '../../../../paradigm-mcp/src/utils/safe-git.js';
import { sessionStateFile, sessionStateRoot } from '../../../../paradigm-mcp/src/utils/session-state.js';
import * as path from 'path';
import { breadcrumbBase } from '../../../../paradigm-mcp/src/utils/gnomon-staged.js';
import { makeGitLineProbe } from './evaluator.js';

/** The MCP session tracker keeps this many breadcrumbs (session-tracker.ts MAX_BREADCRUMBS). */
const BREADCRUMB_CAP = 50;

export interface SessionFacts {
  /** The host session id, when the caller passed one. */
  sessionId?: string;
  /** Session start (ms), from the session's machine-home folder (`started`). */
  sessionStartMs?: number;
  /** Changed files, session-scoped when `filesScope` is `session`. */
  filesModified: string[];
  filesScope: 'session' | 'tree';
  toolsCalled?: string[];
  toolsCalledComplete?: boolean;
  loreRecorded?: boolean;
  gitClean?: boolean;
  lineChanged: (file: string, linePattern: string) => boolean | undefined;
  /** One line per fact that could not be read, for the JSON report. */
  notKnown: string[];
}

function git(rootDir: string, args: string[]): string | undefined {
  try {
    return gitRead(['-c', 'core.quotePath=false', ...args], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return undefined;
  }
}

function lines(out: string | undefined): string[] {
  return (out ?? '').split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean);
}

function isLoreEntry(rel: string): boolean {
  return /(?:^|\/)\.paradigm\/lore\/entries\/.+\.(?:yaml|lore)$/.test(rel);
}

/** Any lore entry file written at or after `sinceMs`. Walks only date folders that can hold one. */
function loreWrittenSince(rootDir: string, sinceMs: number): boolean {
  const entries = path.join(rootDir, '.paradigm', 'lore', 'entries');
  let names: string[];
  try {
    names = fs.readdirSync(entries);
  } catch {
    return false;
  }
  // Date folders are UTC days; a day of slack covers the local/UTC difference.
  const floor = new Date(sinceMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const written = (file: string): boolean => {
    try {
      return fs.statSync(file).mtimeMs >= sinceMs;
    } catch {
      return false;
    }
  };
  for (const name of names) {
    const full = path.join(entries, name);
    if (/\.(?:yaml|lore)$/.test(name)) {
      if (written(full)) return true;
      continue;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(name) && name < floor) continue;
    let inner: string[];
    try {
      inner = fs.readdirSync(full);
    } catch {
      continue;
    }
    if (inner.some((f) => /\.(?:yaml|lore)$/.test(f) && written(path.join(full, f)))) return true;
  }
  return false;
}

/** A session whose files changed this recently counts as active (`identifySession`). */
const ACTIVE_WINDOW_MS = 2 * 60 * 60 * 1000;

export interface IdentifiedSession {
  /** The session id, when one could be named. */
  id?: string;
  /** `given`: passed by the caller; `env`: $PARADIGM_SESSION_ID (the Stop hook sets it); `only-active`: the one session with activity here in the last two hours. */
  source: 'given' | 'env' | 'only-active' | 'none';
  /** Why no session could be named. One sentence, for the caller to print once. */
  reason?: string;
}

const cleanSessionId = (v: string | undefined): string | undefined => (v ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || undefined;

/**
 * Name the session a command run from a shell belongs to. A CLI process is
 * not told its session: the Stop hook exports PARADIGM_SESSION_ID, and
 * `paradigm habits check` run by hand or by an agent's Bash call has nothing.
 * Then the session is the ONE whose machine-home folder (#session-state) was touched in the
 * last two hours (its start marker, its Write/Edit ledger, or any file the
 * hooks keep for it). None, or more than one, is not guessed at.
 */
export function identifySession(rootDir: string, given?: string, now: number = Date.now()): IdentifiedSession {
  const explicit = cleanSessionId(given);
  if (explicit) return { id: explicit, source: 'given' };
  const env = cleanSessionId(process.env.PARADIGM_SESSION_ID);
  if (env) return { id: env, source: 'env' };

  const last = new Map<string, number>();
  let names: string[] = [];
  let dir: string;
  try {
    dir = sessionStateRoot(rootDir);
    names = fs.readdirSync(dir);
  } catch {
    return { source: 'none', reason: 'no session has run in this project (its machine home has no session folder)' };
  }
  // A session is known by its start marker or its ledger; its other files only date it.
  for (const id of names) {
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(id) || id === 'nosid') continue;
    const folder = path.join(dir, id);
    try {
      if (!fs.lstatSync(folder).isDirectory()) continue;
      const files = fs.readdirSync(folder);
      if (!files.includes('started') && !files.includes('touched')) continue;
      for (const f of files.slice(0, 500)) {
        try {
          const at = fs.statSync(path.join(folder, f)).mtimeMs;
          if (at > (last.get(id) ?? 0)) last.set(id, at);
        } catch {
          // removed while reading
        }
      }
    } catch {
      // removed while reading
    }
  }
  const active = [...last.entries()].filter(([, at]) => now - at <= ACTIVE_WINDOW_MS).map(([id]) => id);
  if (active.length === 1) return { id: active[0], source: 'only-active' };
  if (active.length === 0) return { source: 'none', reason: 'no session was active in this project in the last two hours' };
  return { source: 'none', reason: `${active.length} sessions were active in this project in the last two hours, and nothing says which one this is` };
}

/**
 * Read the session facts for `rootDir`. `sessionId` defaults to
 * $PARADIGM_SESSION_ID (the Stop hook exports it); anything but
 * [A-Za-z0-9_-] is dropped, as the hooks do, since it names files.
 */
export function readSessionFacts(rootDir: string, sessionIdArg?: string): SessionFacts {
  const notKnown: string[] = [];
  const sessionId = (sessionIdArg ?? process.env.PARADIGM_SESSION_ID ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || undefined;

  let sessionStartMs: number | undefined;
  let ledger: Set<string> | undefined;
  if (sessionId) {
    try {
      sessionStartMs = fs.statSync(sessionStateFile(rootDir, sessionId, 'started')).mtimeMs;
    } catch {
      sessionStartMs = undefined;
    }
    try {
      ledger = new Set(lines(fs.readFileSync(sessionStateFile(rootDir, sessionId, 'touched'), 'utf8')));
    } catch {
      ledger = undefined;
    }
  }

  // ── Files ──
  const tracked = git(rootDir, ['diff', '--name-only', '--relative', 'HEAD']);
  const untracked = git(rootDir, ['ls-files', '--others', '--exclude-standard']);
  const status = git(rootDir, ['status', '--porcelain']);
  const all = [...new Set([...lines(tracked), ...lines(untracked)])];
  if (tracked === undefined) notKnown.push('files: git could not list changes');

  let filesModified = all;
  let filesScope: SessionFacts['filesScope'] = 'tree';
  if (sessionStartMs !== undefined || ledger) {
    filesScope = 'session';
    filesModified = all.filter((rel) => {
      if (ledger?.has(rel)) return true;
      if (sessionStartMs === undefined) return false;
      try {
        return fs.statSync(path.join(rootDir, rel)).mtimeMs >= sessionStartMs;
      } catch {
        return true; // deleted: in the diff and nothing to date it by
      }
    });
  } else {
    notKnown.push('files: no session start, so every uncommitted change in the tree is counted');
  }

  // ── Tools ──
  let toolsCalled: string[] | undefined;
  let toolsCalledComplete: boolean | undefined;
  if (sessionStartMs === undefined) {
    notKnown.push('tools: no session start, so the breadcrumbs cannot be tied to this session');
  } else {
    const file = path.join(breadcrumbBase(rootDir), '.paradigm', 'session-breadcrumbs.json');
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        breadcrumbs?: Array<{ timestamp?: number; action?: string; tool?: string }>;
      };
      const crumbs = Array.isArray(data.breadcrumbs) ? data.breadcrumbs : [];
      const start = sessionStartMs;
      toolsCalled = [...new Set(
        crumbs
          .filter((c) => c.action === 'tool-call' && typeof c.tool === 'string' && typeof c.timestamp === 'number' && c.timestamp >= start)
          .map((c) => c.tool as string),
      )];
      // At the cap with nothing from before the session left in the list: older
      // calls of this session may have been dropped.
      const oldest = crumbs.reduce((m, c) => (typeof c.timestamp === 'number' && c.timestamp < m ? c.timestamp : m), Infinity);
      toolsCalledComplete = !(crumbs.length >= BREADCRUMB_CAP && oldest >= start);
      if (!toolsCalledComplete) notKnown.push('tools: the breadcrumb list is at its cap; calls made earlier in the session may be missing');
    } catch {
      // No breadcrumbs file: the MCP server recorded nothing for this project
      // since the session began (it writes on every call).
      if (fs.existsSync(file)) {
        notKnown.push('tools: the breadcrumbs file could not be read');
      } else {
        toolsCalled = [];
        toolsCalledComplete = true;
      }
    }
  }

  // ── Lore ──
  let loreRecorded: boolean | undefined;
  if (sessionStartMs !== undefined) {
    loreRecorded = loreWrittenSince(rootDir, sessionStartMs);
  } else if (all.some(isLoreEntry)) {
    loreRecorded = true;
  } else {
    notKnown.push('lore: no session start; no uncommitted lore entry, and a committed one cannot be tied to this session');
  }

  return {
    sessionId,
    sessionStartMs,
    filesModified,
    filesScope,
    toolsCalled,
    toolsCalledComplete,
    loreRecorded,
    gitClean: status === undefined ? undefined : status.trim() === '',
    lineChanged: makeGitLineProbe(rootDir),
    notKnown,
  };
}
