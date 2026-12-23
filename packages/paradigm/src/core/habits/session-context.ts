/**
 * Session facts for the habit evaluator (#habits-session-context).
 *
 * The Stop path (`paradigm compliance-check --trigger on-stop`) and `paradigm
 * habits check` run in a fresh CLI process: they hold no session. This reads
 * what the session left on disk and says, per fact, whether it is known:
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
import * as path from 'path';
import { execFileSync } from 'child_process';
import { breadcrumbBase } from '../../../../paradigm-mcp/src/utils/gnomon-staged.js';
import { makeGitLineProbe } from './evaluator.js';

/** The MCP session tracker keeps this many breadcrumbs (session-tracker.ts MAX_BREADCRUMBS). */
const BREADCRUMB_CAP = 50;

export interface SessionFacts {
  /** The host session id, when the caller passed one. */
  sessionId?: string;
  /** Session start (ms), from .paradigm/.sessions/<id>.started. */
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
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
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

/**
 * Read the session facts for `rootDir`. `sessionId` defaults to
 * $PARADIGM_SESSION_ID (the Stop hook exports it); anything but
 * [A-Za-z0-9_-] is dropped, as the hooks do, since it names files.
 */
export function readSessionFacts(rootDir: string, sessionIdArg?: string): SessionFacts {
  const notKnown: string[] = [];
  const sessionId = (sessionIdArg ?? process.env.PARADIGM_SESSION_ID ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || undefined;
  const sessionsDir = path.join(rootDir, '.paradigm', '.sessions');

  let sessionStartMs: number | undefined;
  let ledger: Set<string> | undefined;
  if (sessionId) {
    try {
      sessionStartMs = fs.statSync(path.join(sessionsDir, `${sessionId}.started`)).mtimeMs;
    } catch {
      sessionStartMs = undefined;
    }
    try {
      ledger = new Set(lines(fs.readFileSync(path.join(sessionsDir, `${sessionId}.touched`), 'utf8')));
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
