/**
 * #receipt-claims: what a receipt's `done` lines can be held to, by machine
 * and cheaply (Paradigm 9.0 slice 4.3, spec E5 "Claims checked by machine").
 *
 * A receipt is model output. Nothing in it is executed: this module reads
 * files inside the project root, the run's own logs under `.paradigm/.sessions`,
 * the agent's transcript (for Bash records only) and asks git two fixed
 * questions with fixed arguments. It never runs a project's tests, never
 * passes a word of the receipt to a shell, and never follows a path out of the
 * root.
 *
 * One `done` item is judged by its kind:
 *
 * The rule under all of it (phase 4 measurement: the check failed 87 truthful
 * receipts in 102 runs): a claim fails only when it can be SHOWN to be false.
 * Everything else is `unverifiable`. A check that fails a truthful receipt is
 * worse than no check.
 *
 *   tN  a trap item            cannot be checked: recorded as claimed (`unverifiable`).
 *   oN  an obligation          by the reporting role:
 *        a role that writes tags (the tester): evidence names a test file; one
 *                   of them carries a valid `@covers` tag for that obligation
 *                   (the file as it is now, else the check map). An existing
 *                   file with no tag is `tag-missing`; `file-missing` only when
 *                   no named test file exists. No test file named: `unverifiable`.
 *        any other role (a builder does not write the tag): a named file this
 *                   run changed is `held`, an existing file it did not change
 *                   is `unverifiable`, `file-missing` when none exists.
 *   cN  a role item            by its trace type (#brief-role-items):
 *        diff       a file the evidence names exists and was changed in this run (it fails
 *                   when none of the files it names was: a line may also name a file it
 *                   left alone, and a machine cannot read the negation);
 *                   A role's `diff` item is "changed only the task files, or list the others":
 *                   it fails `extra-files` when the run's OWN write log holds a source file that
 *                   is neither a task file nor named anywhere in the receipt. Only the write
 *                   log counts (git also shows what another agent changed in the same tree),
 *                   and only for an item the brief printed; with no log it stays as above;
 *        purpose    the same, for the `.purpose` it names;
 *        file       a file it names exists, and each `path:line` has that line: counted
 *                   `located`, not `held`. That the file and line are there says where the
 *                   agent pointed, not that what it said about them is so;
 *        no-source  the run's own write log shows no source file written;
 *        command    the evidence names one of the checks the brief showed: `unverifiable`
 *                   unless the agent's transcript has a Bash call holding that command,
 *                   and then by that call's result;
 *        claim      `unverifiable`.
 *   any other id (no start brief, or an id the brief did not print): the
 *   agent's own numbering, whose meaning nothing here knows. `unverifiable`,
 *   unless no file its evidence names exists at all (`file-missing`). It is
 *   never judged as `diff`: only an item whose trace the brief set
 *   (`<session>.<run>.items`) can fail as `file-unchanged`.
 *
 * A glob or pattern in evidence (`tests/*.test.ts`, anything holding `*`, `?`
 * or a brace) is not a path and is never judged.
 *
 * "Changed in this run" is: a first write the run's own hooks logged, a file
 * the session's Write/Edit ledger lists, a file git shows as modified or
 * untracked that was not already so when the run's first shell command ran,
 * or a file in a commit made since then. With no log and no git the question
 * cannot be answered and the claim is `unverifiable`, never `failed`.
 *
 * Counts: `checked` claims a check ran on, of which `held` passed, `located`
 * only named a file and line that exist, and `failed` did not pass;
 * `unverifiable` the `done` items nothing could be said about. `located` is
 * never added to `held` in a report: it is exposure of a place, not a check
 * of a claim. No
 * report may present an unverifiable claim as verified.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { parseCheckTags } from '@a-company/premise-core';
import { isTestPath } from './test-path.js';
import type { BriefItemTrace } from './brief-role-items.js';
import type { PathForOptions } from './learning-stores.js';
import { sessionStateDir, sessionStateFile } from './session-state.js';
import { machineStateDir } from './learning-stores.js';
import { pathIdSegmentCandidates } from './repo-id.js';
import { gitEnv, gitRead } from './safe-git.js';
import { appendStateFile, removeStateFile, safeMkdirAt, writeStateFile } from './safe-write.js';

/** Why a claim failed. A closed list: these words are the only detail that reaches a prompt. */
export const CLAIM_FAIL_CODES = ['file-missing', 'file-unchanged', 'line-missing', 'tag-missing', 'command-failed', 'wrote-source', 'extra-files'] as const;
export type ClaimFailCode = (typeof CLAIM_FAIL_CODES)[number];

/** What each code means, as the Stop hook and the relay say it. Fixed words. */
export const CLAIM_FAIL_TEXT: Record<ClaimFailCode, string> = {
  'file-missing': 'names a file that does not exist',
  'file-unchanged': 'names a file this run did not change',
  'line-missing': 'names a line the file does not have',
  'tag-missing': 'names a check file with no tag for that obligation',
  'command-failed': 'names a command whose last run in this agent ended in an error',
  'wrote-source': 'says no source file was changed, and this run wrote one',
  'extra-files': 'lists the files changed, and this run wrote one it left out',
};

export interface ClaimCounts { checked: number; held: number; located: number; failed: number; unverifiable: number }

export interface ClaimFailure {
  /** The item id (`c1`, `o2`). */
  item: string;
  code: ClaimFailCode;
  /** A file basename, or `-`. One token. */
  target: string;
}

/** One item of a start brief, as brief-start recorded it for the run. */
export interface RunItem {
  id: string;
  kind: 'trap' | 'obligation' | 'role';
  trace?: BriefItemTrace;
  /** An obligation's key (`#symbol:name[ via way-in]`). */
  key?: string;
  /** A trap's owning component (`#symbol`): where a `conflicts` answer is flagged. */
  owner?: string;
}

/** What brief-start recorded for one run (`<session>.<run>.items`). */
export interface RunItems {
  run: string;
  agentType: string;
  /** The files the start brief covered (at most START_BRIEF_FILES). */
  files: string[];
  /** Every path-like name the prompt gave that was not kept out (capped at 40); the task's own files. */
  taskFiles?: string[];
  items: RunItem[];
  /** The checks the briefs showed (plain test commands only). */
  checks: string[];
}

export interface ClaimInput {
  rootDir: string;
  sessionId: string;
  agentId: string;
  /**
   * True when the reporting role writes `@covers` tags (the tester). Only then is
   * an obligation item held to its tag; a builder naming its real test file is not
   * failed for a tag it is told not to write.
   */
  tags?: boolean;
  transcriptPath?: string;
  /** The folder the agent worked in: a named path is also looked for below it, when it is inside the root. */
  cwd?: string;
  items: ReadonlyArray<{ id: string; status: string; evidence?: string; evidenceCut?: true; /** A trap item's own word, when it used one (`followed`, `conflicts`). */ answer?: 'followed' | 'conflicts' }>;
  brief: RunItems | null;
  /** The work map's `checks.byFile`, when the caller has it. */
  mapCovers?: (file: string) => readonly string[] | undefined;
}

export interface ClaimResult {
  claims: ClaimCounts;
  failures: ClaimFailure[];
  /** Items by kind and status: `{ trap: { done: 1 }, obligation: { notdone: 2 }, role: { done: 2, na: 1 } }`. */
  kinds: Record<string, Record<string, number>>;
}

/** `done` items judged per receipt; the rest are counted `unverifiable`. */
export const CLAIM_ITEMS_MAX = 30;
/** Paths read from one item's evidence. */
export const CLAIM_PATHS_PER_ITEM = 4;
/** How many paths of one evidence line the extra-files check reads (a truthful list of up to this many names is read whole). */
const EXTRA_PATHS_READ = 40;
/** Codes that say the work is done (or was never this agent's to do): a blocker or flag with one does not withhold credit, and does not count as a blocker. */
export const CREDIT_KEEPING_CODES: ReadonlySet<string> = new Set(['brief-wrong', 'waiting-on']);
export const withholdsCredit = (code: string): boolean => !CREDIT_KEEPING_CODES.has(code);
const FILE_READ_MAX = 2 * 1024 * 1024;
const TRANSCRIPT_READ_MAX = 8 * 1024 * 1024;
const GIT_TIMEOUT_MS = 2500;

/** A path as evidence may name it: the characters a brief shows as a plain name. */
const PATH_TOKEN = /^[A-Za-z0-9_@.+/[\]()#$~-]{1,300}$/;
/** File name endings a path may carry. A closed list: `stock.remove` is a method and `e.g` a word, not files. */
export const RECEIPT_FILE_EXT: ReadonlySet<string> = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'json', 'jsonl', 'yaml', 'yml', 'md', 'mdx', 'sh', 'bash', 'zsh', 'ps1', 'py', 'rb', 'go', 'rs',
  'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte',
  'sql', 'toml', 'ini', 'cfg', 'conf', 'env', 'lock', 'txt', 'xml', 'svg', 'png', 'jpg', 'gif', 'csv', 'diff', 'patch', 'log', 'purpose',
  'agent', 'db', 'proto', 'graphql', 'gradle', 'tf', 'dart', 'lua', 'ex', 'exs', 'scala', 'pen',
]);

export interface NamedPath { rel: string; line?: number }

/**
 * The project files one evidence text names: root-relative, with no `.` or
 * `..` segment, at most CLAIM_PATHS_PER_ITEM. An absolute path counts only
 * under the root. Anything else (`../../etc/passwd`, `~/x`, a URL, a path with
 * a character outside the plain set) is not a path this module will look at.
 * Nor is a glob or pattern: a token holding `*`, a brace, or a `?` that is not
 * its last character, and every piece of a `{a,b}` group.
 */
export function namedPaths(rootDir: string, evidence: string, cut = false, max = CLAIM_PATHS_PER_ITEM): NamedPath[] {
  const root = path.resolve(rootDir).split(path.sep).join('/');
  // a `{a,b}` group would be split at its comma into pieces that look like paths: the whole pattern goes first
  const raw = evidence.replace(/[^\s`'"]*\{[^{}\s]*\}[^\s`'"]*/g, ' ').split(/[\s,;`'"<>=|]+/).filter(Boolean);
  // the last token of a cut text may be a piece of a path
  if (cut) raw.pop();
  const out: NamedPath[] = [];
  for (const tok of raw.slice(0, 80)) {
    if (out.length >= max) break;
    // emphasis a model wrapped a path in (`**src/a.ts**`) is not a pattern; any other `*` is
    const plain = tok.replace(/^(\*{1,3})([^*]+)\1$/, '$2').replace(/([^*/])\*{2,3}$/, '$1');
    if (/[*{}]/.test(plain) || /\?(?=[^?.,:!)\]])/.test(plain)) continue;
    // a leading `[` belongs to the path when the token closes it (`[id]/page.ts`); only `(` and `{` are never part of a path
    let t = plain.replace(/\\/g, '/').replace(/^[({]+/, '').replace(/^\[(?![^\]]*\])/, '').replace(/[)\]}.,:!?]+$/, '');
    if (t.includes('://')) continue;
    let line: number | undefined;
    const m = /^(.*?):(\d{1,7})(?:[-:]\d{1,7})*$/.exec(t);
    if (m) {
      t = m[1];
      line = Number(m[2]);
    }
    if (t.startsWith(`${root}/`)) t = t.slice(root.length + 1);
    t = t.replace(/^(?:\.\/)+/, '');
    if (!t || t.startsWith('/') || /^[A-Za-z]:/.test(t) || t.startsWith('~') || !PATH_TOKEN.test(t)) continue;
    if (t.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) continue;
    // a path, not a word: its last segment is `.purpose` or carries a known file ending
    const base = t.slice(t.lastIndexOf('/') + 1);
    const ext = /[^.]\.([A-Za-z0-9]{1,8})$/.exec(base)?.[1].toLowerCase();
    if (base !== '.purpose' && (ext === undefined || !RECEIPT_FILE_EXT.has(ext))) continue;
    if (!out.some((p) => p.rel === t)) out.push({ rel: t, ...(line !== undefined ? { line } : {}) });
  }
  return out;
}

/** The file, when it is a regular file whose real path stays inside the real root. Never follows a link out. */
function insideFile(rootDir: string, rel: string): { abs: string; size: number } | null {
  try {
    const root = fs.realpathSync(path.resolve(rootDir));
    const abs = path.join(root, ...rel.split('/'));
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) {
      const real = fs.realpathSync(abs);
      if (real !== root && !real.startsWith(root + path.sep)) return null;
      const rst = fs.statSync(real);
      return rst.isFile() ? { abs: real, size: rst.size } : null;
    }
    // a folder on the way may be a link: the real path decides
    const real = fs.realpathSync(abs);
    if (!real.startsWith(root + path.sep)) return null;
    return st.isFile() ? { abs: real, size: st.size } : null;
  } catch {
    return null;
  }
}

function readBounded(file: { abs: string; size: number }): string | null {
  if (file.size > FILE_READ_MAX) return null;
  try {
    return fs.readFileSync(file.abs, 'utf8');
  } catch {
    return null;
  }
}


function linesOf(file: string, max = 5000): string[] {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').slice(0, max).filter(Boolean);
  } catch {
    return [];
  }
}

interface Changed {
  /** Root-relative files changed in this run, by any of the four routes. */
  files: Set<string>;
  /** Files whose state at the agent's start cannot be told (no start time, or a kind the baseline does not list): a claim about one is unverifiable. */
  unknown: Set<string>;
  /** Source files the run's own hooks logged as written (never a test file). */
  wrote: string[];
  /** False when neither a log nor git could say: the question has no answer. */
  known: boolean;
  /**
   * True when the picture is whole: the run's baseline was taken and every git call the run needed answered.
   * With it, a negative judgment (`file-unchanged`, an unchanged diff or purpose) is made on `files`.
   */
  complete: boolean;
  /** Files this run's own logs name (write and touched lines): the run changed them, whatever git says. */
  logged: Set<string>;
  /** Files git shows dirty or untracked now, root-relative. Empty when git did not answer. */
  dirty: Set<string>;
  /** True when git answered everything asked of it: `status`, and the commits since the baseline. Without a baseline, a file git shows clean and no log names was not changed by this run. */
  gitAnswered: boolean;
}

/**
 * A file that is absent, git shows dirty (a deletion), and no log names: without a complete picture that deletion is unknown,
 * so it is unverifiable rather than file-missing (a missing file git does not show stays file-missing).
 */
export function isDeletedUnknown(c: Changed, rel: string, present: boolean): boolean {
  return !present && !c.complete && c.dirty.has(rel) && !changedIn(c, rel);
}

/** Whether this run changed the file. With a complete picture, `files`; without one, only what the run's own logs name. */
export function changedIn(c: Changed, rel: string): boolean {
  return c.complete ? c.files.has(rel) : c.logged.has(rel);
}

/** True when the folder is inside a git work tree (a `.git` at it or above it). */
function inGitRepo(root: string): boolean {
  for (let d = path.resolve(root); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
}

function git(root: string, args: string[]): string | null {
  try {
    // Read-only calls in whatever folder the run was in: #safe-git's flags and environment (no fsmonitor program, no hooks, no pager).
    return gitRead(['-c', 'core.quotePath=false', '-C', root, ...args], {
      encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], env: gitEnv(),
    });
  } catch {
    return null;
  }
}

/**
 * The first start of an agent, in whole epoch seconds, from its start file: `first <epoch>` at the first start, or
 * `resume <resume epoch> <first epoch>` after a resume (the first epoch is the start). Anything else, a symlink or an
 * unreadable file gives null: no start time.
 */
export function startEpochOf(file: string): number | null {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const line = fs.readFileSync(file, 'utf8').split('\n')[0].trim();
    const m = /^first (\d{1,12})$/.exec(line) ?? /^resume \d{1,12} (\d{1,12})$/.exec(line);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** The epoch second an agent was last resumed at, from the same file (word 2 of a `resume` line). Null for a first start or no file. */
export function resumeEpochOf(file: string): number | null {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const m = /^resume (\d{1,12})(?: \d{1,12})?$/.exec(fs.readFileSync(file, 'utf8').split('\n')[0].trim());
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** True when the file was written in second `sec` or later (a write in the start second is after the start). False when it cannot be read. */
function writtenAtOrAfter(abs: string, sec: number): boolean {
  try {
    // the later of mtime and ctime: `mv` and `cp -p` keep an old mtime, and ctime cannot be set back
    const st = fs.statSync(abs);
    return Math.floor(Math.max(st.mtimeMs, st.ctimeMs) / 1000) >= sec;
  } catch {
    return false;
  }
}

/** Later baseline heads read for commits left on another branch. */
const HEADS_READ = 12;

/** Folders the hook's own source rule leaves out (paradigm-resolve.sh `src()`): docs/, build output, dependencies, dot-folders and dot-files. */
const UNLISTED_FOLDER = /(?:^|\/)(?:\.[^/]*|docs|node_modules|dist|coverage)(?:\/|$)/;
/** Source files the baseline lists (what the PreToolUse Bash hook writes): source and .purpose files, never tests. */
const listedKind = (rel: string): boolean => rel.endsWith('.purpose') || (!UNLISTED_FOLDER.test(rel) && /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|go|py|rs|java|kt|rb|php|cs|swift|c|h|cc|cpp|hpp)$/.test(rel) && !isTestPath(rel));


/** What this run changed. One `git status`, and one `git diff --name-only` when HEAD moved since the run's baseline. */
export function changedInRun(rootDir: string, sessionId: string, agentId: string): Changed {
  const root = path.resolve(rootDir);
  const sid = sessionId || 'nosid';
  // The run's own logs: in the session's machine-home folder (#session-state), never in the workspace.
  let dir: string;
  try { dir = sessionStateDir(root, sid); } catch { dir = ''; }
  const runFile = (name: string): string => (dir ? path.join(dir, `${agentId ? `${agentId}.` : ''}${name}`) : '');
  const files = new Set<string>();
  const logged = new Set<string>();
  const dirty = new Set<string>();
  const wrote: string[] = [];
  let known = false;
  const runLog = runFile('briefs');
  if (runLog && fs.existsSync(runLog)) known = true;
  for (const line of linesOf(runLog, 2000)) {
    const [word, , , key] = line.split(' ');
    if (word === 'write' && key) {
      files.add(key);
      logged.add(key);
      wrote.push(key);
    }
  }
  const touched = dir ? path.join(dir, 'touched') : '';
  if (touched && fs.existsSync(touched)) known = true;
  for (const f of linesOf(touched)) {
    files.add(f);
    logged.add(f);
  }

  // git: what is dirty now against what was dirty at the run's baseline, and the files of the commits since the FIRST baseline HEAD
  // (the hook appends a `#head` after each command that moves HEAD: the first one is the run's start).
  const baseLines = linesOf(runFile('bash-baseline'), 5000);
  const before = new Set(baseLines.filter((l) => !l.startsWith('#')));
  const baseHead = baseLines.find((l) => l.startsWith('#head '))?.slice(6).trim() ?? '';
  const hasBaseline = fs.existsSync(runFile('bash-baseline'));
  const unknown = new Set<string>();
  let gitBroken = false;
  let gitAnswered = false;
  // The agent's start (`started.<agent id>`, its first epoch). No start time: a file dirty at the baseline cannot be placed in time.
  const startSec: number | null = dir && agentId ? startEpochOf(path.join(dir, `started.${agentId}`)) : null;
  const prefix = git(root, ['rev-parse', '--show-prefix']);
  if (prefix === null) {
    if (inGitRepo(root)) gitBroken = true;
  } else {
    const pre = prefix.trim();
    const status = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', '.']);
    if (status === null) gitBroken = true;
    else {
      known = true;
      gitAnswered = true;
      const dirtyNow = new Set<string>();
      for (const rec of status.split('\0')) {
        if (rec.length < 4) continue;
        const full = rec.slice(3);
        const rel = pre && full.startsWith(pre) ? full.slice(pre.length) : full;
        dirty.add(rel);
        dirtyNow.add(rel);
        const abs = path.join(root, rel);
        const present = fs.existsSync(abs);
        if (before.has(rel)) {
          // dirty at the baseline and deleted now: the run did that
          if (!present) files.add(rel);
          else if (startSec === null) unknown.add(rel);
          else if (writtenAtOrAfter(abs, startSec)) files.add(rel);
        } else if (!hasBaseline) {
          // no baseline: a dirty source file is taken as this run's; a dirty .purpose cannot be placed
          if (listedKind(rel) && rel.endsWith('.purpose')) unknown.add(rel);
          else files.add(rel);
        } else if (listedKind(rel)) {
          files.add(rel); // clean at the baseline, dirty now: the run's
        } else if (!present) {
          files.add(rel);
        } else if (startSec === null) {
          unknown.add(rel); // a kind the baseline does not list: it may have been dirty before the run
        } else if (writtenAtOrAfter(abs, startSec)) {
          files.add(rel);
        }
      }
      // dirty at the baseline and clean now: the run put it back (or committed it)
      if (hasBaseline) for (const b of before) if (!dirtyNow.has(b)) files.add(b);
    }
    if (baseHead === '(initial)' || /^[0-9a-f]{7,64}$/.test(baseHead)) {
      // The commits reachable from HEAD or from any later `#head` (a branch the run committed on and left), and not from the first.
      // -c: a merge lists only the files that differ from every parent, the ones resolved by hand. --no-renames: a committed rename
      // shows the old path as deleted. A commit older than the start came in with a pull or a checkout. No start time: every commit.
      const later = [...new Set(baseLines.filter((l) => /^#head [0-9a-f]{7,64}$/.test(l)).map((l) => l.slice(6)))].filter((h) => h !== baseHead).slice(-HEADS_READ);
      const tips = ['HEAD', ...later.reverse()];
      const log = git(root, ['log', '-c', '--root', '--no-renames', '--relative', '--name-only', '--format=%x00%H %ct', ...tips, ...(baseHead === '(initial)' ? [] : [`^${baseHead}`]), '--', '.']);
      if (log === null) gitBroken = true;
      else {
        const committed = new Set<string>();
        for (const chunk of log.split('\0').slice(1)) {
          const [header, ...names] = chunk.split('\n');
          const sec = Number((header ?? '').split(' ')[1]);
          if (!Number.isFinite(sec)) continue;
          if (startSec !== null && sec < startSec) continue;
          for (const f of names) if (f) committed.add(f);
        }
        // An amended or rebased commit lists files the run never changed: one counts only when it differs between the start and a tip.
        if (baseHead === '(initial)') for (const f of committed) files.add(f);
        else {
          for (const tip of tips) {
            if (committed.size === 0) break;
            const net = git(root, ['diff', '--name-only', '--no-renames', '--relative', baseHead, tip, '--']);
            if (net === null) { gitBroken = true; break; }
            for (const f of net.split('\n')) if (committed.delete(f)) files.add(f);
          }
        }
      }
    } else if (hasBaseline) {
      gitBroken = true; // a baseline with no readable start commit: what was committed since cannot be told
    }
  }
  // A history that could not be read is no answer: a clean file may have been committed by the run, so nothing is judged unchanged.
  if (gitBroken) gitAnswered = false;
  return { files, unknown, wrote, known, complete: hasBaseline && gitAnswered, logged, dirty, gitAnswered };
}

/**
 * The Bash calls of an agent run, from its transcript: the command of each
 * `tool_use` named Bash and whether its `tool_result` was an error. Only those
 * two record shapes are read. Null when the file cannot be read.
 */
export function bashCallsOf(file: string | undefined | null): Array<{ command: string; error: boolean | null }> | null {
  if (!file || !path.isAbsolute(file) || !file.endsWith('.jsonl')) return null;
  let text: string;
  try {
    if (fs.statSync(file).size > TRANSCRIPT_READ_MAX) return null;
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const byId = new Map<string, { command: string; error: boolean | null }>();
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, depth + 1);
      return;
    }
    const o = node as Record<string, unknown>;
    if (o.type === 'tool_use' && o.name === 'Bash' && typeof o.id === 'string') {
      const cmd = (o.input as Record<string, unknown> | undefined)?.command;
      if (typeof cmd === 'string') byId.set(o.id, { command: cmd.slice(0, 4000), error: null });
      return;
    }
    if (o.type === 'tool_result' && typeof o.tool_use_id === 'string') {
      const call = byId.get(o.tool_use_id);
      if (call) call.error = o.is_error === true;
      return;
    }
    if (o.message) visit(o.message, depth + 1);
    if (o.content) visit(o.content, depth + 1);
  };
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) continue;
    try {
      visit(JSON.parse(line), 0);
    } catch {
      // not a record
    }
  }
  return [...byId.values()];
}

/**
 * Where a named path is, when it is not at the root as written: agents write
 * `allocation.ts` or `orders/allocation.ts` for `src/orders/allocation.ts`.
 * The one task or changed file that ends with it, else null (the name is then
 * not judged: two candidates, or none, say nothing).
 */
function resolveNamed(rootDir: string, rel: string, candidates: () => Iterable<string>, below = ''): string | null {
  if (insideFile(rootDir, rel)) return rel;
  if (below && insideFile(rootDir, `${below}/${rel}`)) return `${below}/${rel}`;
  const hits = new Set<string>();
  for (const c of candidates()) if (c === rel || c.endsWith(`/${rel}`)) hits.add(c);
  return hits.size === 1 ? [...hits][0] : null;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();
const baseOf = (rel: string): string => {
  const b = rel.split('/').pop() ?? '';
  return /^[A-Za-z0-9#$^!~@._:/-]{1,40}$/.test(b) ? b : '-';
};

/** True when the first folder of a root-relative path exists at the root or below the agent's folder. Never follows the path out of the root. */
function firstSegmentExists(rootDir: string, rel: string, below: string): boolean {
  const first = rel.split('/')[0];
  if (!first || first === '.' || first === '..') return false;
  const root = path.resolve(rootDir);
  for (const base of [root, ...(below ? [path.join(root, below)] : [])]) {
    try {
      if (fs.lstatSync(path.join(base, first)).isDirectory()) return true;
    } catch { /* not there */ }
  }
  return false;
}

/**
 * Judge the `done` items of one receipt. Reads only; never throws (a check
 * that cannot run leaves its claim `unverifiable`).
 */
export function checkClaims(input: ClaimInput): ClaimResult {
  const claims: ClaimCounts = { checked: 0, held: 0, located: 0, failed: 0, unverifiable: 0 };
  const failures: ClaimFailure[] = [];
  const kinds: Record<string, Record<string, number>> = {};
  const known = new Map((input.brief?.items ?? []).map((i) => [i.id, i]));
  const kindOf = (id: string): string => known.get(id)?.kind ?? (/^t\d+$/.test(id) ? 'trap' : /^o\d+$/.test(id) ? 'obligation' : /^c\d+$/.test(id) ? 'role' : 'other');
  for (const item of input.items) {
    const kind = kindOf(item.id);
    const k = (kinds[kind] ??= {});
    // A trap item keeps the word it was answered with (`followed`, `na`, `conflicts`): `done` says nothing about a trap.
    // The run's overall item counts still map followed to done and conflicts to notdone (receipt.ts).
    const word = kind === 'trap' && (item.answer === 'followed' || item.answer === 'conflicts') ? item.answer : item.status;
    k[word] = (k[word] ?? 0) + 1;
  }

  let changed: Changed | null = null;
  const changedOnce = (): Changed => (changed ??= changedInRun(input.rootDir, input.sessionId, input.agentId));
  let bash: ReturnType<typeof bashCallsOf> | undefined;
  const bashOnce = (): ReturnType<typeof bashCallsOf> => (bash === undefined ? (bash = bashCallsOf(input.transcriptPath)) : bash);

  const held = (): void => { claims.checked++; claims.held++; };
  const located = (): void => { claims.checked++; claims.located++; };
  const fail = (item: string, code: ClaimFailCode, target: string): void => {
    claims.checked++;
    claims.failed++;
    if (failures.length < 20) failures.push({ item, code, target });
  };

  // The agent's folder as a root-relative prefix, when it is inside the root and plain.
  let below = '';
  if (input.cwd) {
    const rel = path.relative(path.resolve(input.rootDir), path.resolve(input.cwd)).split(path.sep).join('/');
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && PATH_TOKEN.test(rel) && !rel.split('/').some((s) => s === '.' || s === '..')) below = rel;
  }

  let judged = 0;
  for (const item of input.items) {
    if (item.status !== 'done') continue;
    if (++judged > CLAIM_ITEMS_MAX) {
      claims.unverifiable++;
      continue;
    }
    try {
      const meta = known.get(item.id);
      const kind = kindOf(item.id);
      const evidence = typeof item.evidence === 'string' ? item.evidence : '';
      if (kind === 'trap') {
        claims.unverifiable++;
        continue;
      }
      // A name that is not at the root as written is looked for among the task's and the run's files;
      // a bare name found nowhere is a word, a path with a folder found nowhere is a missing file.
      const candidates = function* (): Iterable<string> {
        yield* input.brief?.files ?? [];
        yield* changedOnce().files;
      };
      const paths: NamedPath[] = [];
      // A bare `.purpose` names no folder: it is never resolved to the root's file (the one it names may be another's).
      let bareNamed = false;
      for (const p of namedPaths(input.rootDir, evidence, item.evidenceCut === true)) {
        if (p.rel === '.purpose') {
          bareNamed = true;
          continue;
        }
        const at = resolveNamed(input.rootDir, p.rel, candidates, below);
        if (at) paths.push({ ...p, rel: at });
        // A path with a folder that is found nowhere is a missing file only when its first folder is
        // real (at the root, or below the agent's folder). `src/x.ts` written from inside a package
        // of a monorepo names a folder the root does not have: that cannot be judged (review I1).
        else if (p.rel.includes('/') && firstSegmentExists(input.rootDir, p.rel, below)) paths.push(p);
      }

      // An id the brief did not print (no start brief, or the agent's own numbering): nothing here
      // knows what the line claims, so it cannot be shown false by a file it only read. Only a
      // line none of whose named files exists at all fails.
      if (!meta || (kind === 'role' && !meta.trace)) {
        if (paths.length === 0 || paths.some((p) => insideFile(input.rootDir, p.rel) !== null || changedOnce().files.has(p.rel))) claims.unverifiable++;
        else fail(item.id, 'file-missing', baseOf(paths[0].rel));
        continue;
      }

      if (kind === 'obligation') {
        if (!meta.key) {
          claims.unverifiable++;
          continue;
        }
        if (!input.tags) {
          // A role that does not write tags (a builder is told not to): the item is held to the
          // file it names, never to a tag. Changed in this run: held. There and unchanged: no answer.
          if (paths.length === 0) {
            claims.unverifiable++;
            continue;
          }
          let there = false;
          let changedHere = false;
          let deletedUnknown = false;
          for (const p of paths) {
            const c = changedOnce();
            if (c.known && changedIn(c, p.rel)) changedHere = true;
            const present = insideFile(input.rootDir, p.rel) !== null;
            if (present || changedIn(c, p.rel)) there = true;
            if (isDeletedUnknown(c, p.rel, present)) deletedUnknown = true;
          }
          if (changedHere) held();
          else if (there || deletedUnknown || paths.some((p) => changedOnce().unknown.has(p.rel))) claims.unverifiable++;
          else fail(item.id, 'file-missing', baseOf(paths[0].rel));
          continue;
        }
        const tests = paths.filter((p) => isTestPath(p.rel));
        if (tests.length === 0) {
          claims.unverifiable++;
          continue;
        }
        let ok = false;
        let untagged = '';
        let deletedUnknown = false;
        for (const p of tests) {
          const file = insideFile(input.rootDir, p.rel);
          if (!file) {
            if (isDeletedUnknown(changedOnce(), p.rel, false)) deletedUnknown = true;
            continue;
          }
          const text = readBounded(file);
          const now = text === null ? [] : parseCheckTags(text).covers.map((c) => c.key);
          if (now.includes(meta.key) || (input.mapCovers?.(p.rel) ?? []).includes(meta.key)) ok = true;
          else if (!untagged) untagged = p.rel;
        }
        // the more specific result first: a file that is there and has no tag says more than one that is not there
        if (ok) held();
        else if (untagged) fail(item.id, 'tag-missing', baseOf(untagged));
        else if (deletedUnknown) claims.unverifiable++;
        else fail(item.id, 'file-missing', baseOf(tests[0].rel));
        continue;
      }

      const trace: BriefItemTrace = meta.trace ?? 'claim';

      if (trace === 'claim') {
        claims.unverifiable++;
        continue;
      }
      if (trace === 'no-source') {
        const c = changedOnce();
        if (c.wrote.length > 0) fail(item.id, 'wrote-source', baseOf(c.wrote[0]));
        else if (c.known) held();
        else claims.unverifiable++;
        continue;
      }
      if (trace === 'command') {
        const text = squash(evidence);
        const named = (input.brief?.checks ?? []).map(squash).filter((c) => c.length >= 4 && text.includes(c));
        const calls = named.length > 0 ? bashOnce() : null;
        if (!calls) {
          claims.unverifiable++;
          continue;
        }
        let ran = 0;
        let bad = false;
        for (const check of named) {
          const last = [...calls].reverse().find((c) => squash(c.command).includes(check));
          if (!last || last.error === null) continue;
          ran++;
          if (last.error) bad = true;
        }
        if (bad) fail(item.id, 'command-failed', '-');
        else if (ran === named.length) held();
        else claims.unverifiable++;
        continue;
      }
      // "Changed only the task files, or list the others and why" (a role's `diff` item the brief
      // printed): held against the run's own write log. A source file this run wrote that is not a
      // task file and is named nowhere in the receipt fails the item. Git's view is not used here:
      // it also shows what another agent changed in the same tree, which is not this run's doing.
      if (trace === 'diff' && meta.kind === 'role' && (input.brief?.files.length ?? 0) > 0) {
        const c = changedOnce();
        if (c.known && c.wrote.length > 0) {
          // A line that names no path says nothing the extra-files check can read: unverifiable, not failed.
          if (paths.length === 0) {
            claims.unverifiable++;
            continue;
          }
          const task = new Set([...(input.brief?.taskFiles ?? []), ...(input.brief?.files ?? [])]);
          const named = new Set<string>();
          // A line that names more paths than are read, or that was cut at the evidence limit, may name the extra file in
          // the part not read: then an unnamed changed file is unverifiable, not failed.
          let truncated = false;
          for (const other of input.items) {
            if (typeof other.evidence !== 'string') continue;
            const got = namedPaths(input.rootDir, other.evidence, other.evidenceCut === true, EXTRA_PATHS_READ);
            if (other.evidenceCut === true || got.length >= EXTRA_PATHS_READ || other.evidence.split(/\s+/).length > 80) truncated = true;
            for (const p of got) named.add(resolveNamed(input.rootDir, p.rel, candidates, below) ?? p.rel);
          }
          const extra = c.wrote.filter((f) => !task.has(f) && !named.has(f) && !f.endsWith('.purpose') && !`/${f}`.includes('/.paradigm/')).sort();
          if (extra.length > 0) {
            if (truncated) claims.unverifiable++;
            else fail(item.id, 'extra-files', baseOf(extra[0]));
            continue;
          }
        }
      }
      // file, diff, purpose: about the paths the evidence names
      const about = trace === 'purpose' ? paths.filter((p) => p.rel === '.purpose' || p.rel.endsWith('/.purpose')) : paths;
      if (about.length === 0) {
        // A bare `.purpose` is held when this run changed a .purpose file; otherwise it cannot be judged.
        // Changed: held. Not changed and git answers with no .purpose dirty, untracked or logged: failed. Anything it cannot attribute: unverifiable.
        const c = bareNamed && trace === 'purpose' ? changedOnce() : null;
        const isPurpose = (f: string): boolean => f === '.purpose' || f.endsWith('/.purpose');
        if (c && c.known && [...(c.complete ? c.files : c.logged)].some(isPurpose)) held();
        else if (c && [...c.unknown].some(isPurpose)) claims.unverifiable++;
        else if (c && c.known && c.gitAnswered && ![...c.dirty].some(isPurpose)) fail(item.id, 'file-unchanged', '.purpose');
        else claims.unverifiable++;
        continue;
      }
      // An evidence line may also name files it did NOT touch ("fulfil.ts was left alone"): a
      // machine cannot read the negation. So a line fails only when nothing it names bears it
      // out: no named file exists, or (diff, purpose) none of them was changed in this run.
      // A `path:line` is exact: a line the file does not have fails on its own.
      const wantsChange = trace === 'diff' || trace === 'purpose';
      let exists = 0;
      let changedHere = 0;
      let unknown = false;
      let absentUnknown = false;
      let badLine = '';
      for (const p of about) {
        const file = insideFile(input.rootDir, p.rel);
        if (!file) {
          // a file this run deleted is a change, not a missing file. Without a complete picture, a deletion no log names is unknown.
          if (wantsChange) {
            const c = changedOnce();
            if (changedIn(c, p.rel)) {
              exists++;
              changedHere++;
            } else if (!c.complete && c.dirty.has(p.rel)) absentUnknown = true;
          }
          continue;
        }
        exists++;
        if (p.line !== undefined && !badLine) {
          const text = readBounded(file);
          if (text !== null && text.split('\n').length < p.line) badLine = p.rel;
        }
        if (wantsChange) {
          const c = changedOnce();
          if (!c.known) unknown = true;
          else if (changedIn(c, p.rel)) changedHere++;
        }
      }
      if (exists === 0) {
        if (absentUnknown) claims.unverifiable++;
        else fail(item.id, 'file-missing', baseOf(about[0].rel));
        continue;
      }
      else if (badLine) fail(item.id, 'line-missing', baseOf(badLine));
      else if (!wantsChange) located();
      else if (changedHere > 0) held();
      // "unchanged" is a negative. With a complete picture it is judged on the files. Without a baseline (no shell call
      // can have committed, so git's clean files are this run's) it fails when git answers and no named file is dirty
      // or untracked: a dirty one cannot be attributed to this run, so it is unverifiable.
      else if (unknown || about.some((p) => changedOnce().unknown.has(p.rel))) claims.unverifiable++;
      else if (changedOnce().complete) fail(item.id, 'file-unchanged', baseOf(about[0].rel));
      else if (changedOnce().gitAnswered && !about.some((p) => changedOnce().dirty.has(p.rel))) fail(item.id, 'file-unchanged', baseOf(about[0].rel));
      else claims.unverifiable++;
    } catch {
      claims.unverifiable++;
    }
  }
  return { claims, failures, kinds };
}

// ── Whether the Stop hook holds a failed claim at this project's level ──

/**
 * The `receipt-claims` severity of a project, read the way `paradigm
 * enforcement resolve` reads it: the level's preset (block at strict and
 * balanced, off at minimal and none; a project with no level is at none) and a
 * per-check override. `holds` is true only at `block`: at any other severity a
 * failed claim is relayed and recorded, and the Stop hook lets the turn end.
 * `clause` is the one short clause the relay line and doctor add then (empty
 * when Stop holds); its words are fixed and it carries no repository text.
 */
export function claimsStopHold(rootDir: string): { level: string; severity: 'block' | 'warn' | 'off'; holds: boolean; clause: string } {
  let level = 'none';
  let override = '';
  try {
    const config = yaml.load(fs.readFileSync(path.join(path.resolve(rootDir), '.paradigm', 'config.yaml'), 'utf8')) as { enforcement?: { level?: unknown; checks?: Record<string, unknown> } } | null;
    const e = config && typeof config === 'object' ? config.enforcement : undefined;
    if (e && typeof e === 'object') {
      if (e.level === 'strict' || e.level === 'balanced' || e.level === 'minimal' || e.level === 'none') level = e.level;
      const o = e.checks && typeof e.checks === 'object' ? e.checks['receipt-claims'] : undefined;
      if (o === 'block' || o === 'warn' || o === 'off') override = o;
    }
  } catch {
    // no config, or one that is not YAML: the default level
  }
  const severity = (override || (level === 'strict' || level === 'balanced' ? 'block' : 'off')) as 'block' | 'warn' | 'off';
  const holds = severity === 'block';
  return { level, severity, holds, clause: holds ? '' : override ? `Stop will not hold it (check is ${severity})` : `Stop will not hold it (level ${level})` };
}

// ── The session's failed claims, the Stop hold reads them ──

/**
 * `<session>.claims-failed`: one line per failed claim,
 * `<run> <agent type> <item> <code> <target>`, every field a token. The Stop
 * hook holds once for a set of these (claude-code-stop.sh); `paradigm receipt
 * waive <run>` and a later clean receipt from the same agent type remove them.
 */
export const claimsFailedFile = (rootDir: string, sessionId: string, opts: PathForOptions = {}): string => sessionStateFile(path.resolve(rootDir), sessionId || 'nosid', 'claims-failed', opts);
/** `claims-waived`: failed claims waived away from a terminal (`<run> <agent type> <item> <code> <target>`). The Stop hook keeps saying so; it never holds for them. */
export const claimsWaivedFile = (rootDir: string, sessionId: string, opts: PathForOptions = {}): string => sessionStateFile(path.resolve(rootDir), sessionId || 'nosid', 'claims-waived', opts);

/** The failed-claim file keeps this many lines: reads take the last ones, and every rewrite keeps the same count (one limit). */
const FAILED_LINES = 200;
const FAILED_LINE = /^r-[0-9a-f]{8} [A-Za-z0-9:._-]{1,80} [a-z][a-z0-9._-]{0,23} [a-z-]{1,24} [A-Za-z0-9#$^!~@._:/-]{1,40}$/;

/** The last `max` lines of a file, reading at most its last 256 KB (appends grow the file; the head is not the newest). */
function tailLinesOf(file: string, max: number): string[] {
  try {
    const size = fs.statSync(file).size;
    const from = Math.max(0, size - 256 * 1024);
    const fd = fs.openSync(file, 'r');
    let text = '';
    try {
      const buf = Buffer.alloc(size - from);
      fs.readSync(fd, buf, 0, buf.length, from);
      text = buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
    const lines = text.split('\n');
    if (from > 0) lines.shift();
    return lines.filter(Boolean).slice(-max);
  } catch {
    return [];
  }
}

export function readFailedClaims(file: string): string[] {
  return tailLinesOf(file, FAILED_LINES).filter((l) => FAILED_LINE.test(l));
}

function writeFailedClaims(file: string, lines: string[]): void {
  if (lines.length === 0) {
    removeStateFile(file);
    return;
  }
  safeMkdirAt(path.dirname(file), { mode: 0o700 });
  writeStateFile(file, `${lines.slice(-FAILED_LINES).join('\n')}\n`);
}

/** Appends the run's failed claims: two runs ending at once must not lose each other's lines (no read-modify-write). */
export function recordFailedClaims(rootDir: string, sessionId: string, run: string, agentType: string, failures: readonly ClaimFailure[], opts: PathForOptions = {}): void {
  const file = claimsFailedFile(rootDir, sessionId, opts);
  const lines = failures.map((f) => `${run} ${agentType} ${f.item} ${f.code} ${f.target}`).filter((l) => FAILED_LINE.test(l));
  if (lines.length === 0) return;
  safeMkdirAt(path.dirname(file), { mode: 0o700 });
  appendStateFile(file, `${lines.join('\n')}\n`, { root: rootDir });
}

/**
 * A later clean, credited receipt from the same agent type is that work done again: its failed claims are resolved
 * when it is the same run, or when the failed run's files (`filesOf`) share a file with this run's. A run with no known
 * files on either side does not clear. The rewrite is read-modify-write: a line appended in between can be lost.
 */
export function resolveFailedClaims(rootDir: string, sessionId: string, agentType: string, now: RunWork, workOf: (run: string) => RunWork, opts: PathForOptions = {}): void {
  const file = claimsFailedFile(rootDir, sessionId, opts);
  const had = readFailedClaims(file);
  if (had.length === 0) return;
  const left = had.filter((l) => {
    const [failedRun, type] = l.split(' ');
    if (type !== agentType) return true;
    return !sameWork(now, workOf(failedRun));
  });
  if (left.length !== had.length) writeFailedClaims(file, left);
}

/** One run's work, for the same-work rule: its run id, the agent id it ran as (null when unknown), and the files it covers. */
export interface RunWork { run: string; agentId: string | null; files: ReadonlySet<string> }

/** The files a run's own write log names (`<agent id>.briefs` write lines), root-relative. Empty without an agent id or a log. */
export function writtenBy(rootDir: string, sessionId: string, agentId: string | null): Set<string> {
  const out = new Set<string>();
  if (!agentId || !/^[A-Za-z0-9_-]{1,80}$/.test(agentId)) return out;
  let dir: string;
  try { dir = sessionStateDir(path.resolve(rootDir), sessionId || 'nosid'); } catch { return out; }
  for (const line of linesOf(path.join(dir, `${agentId}.briefs`), 2000)) {
    const [word, , , key] = line.split(' ');
    if (word === 'write' && key) out.add(key);
  }
  return out;
}

/**
 * Whether an older run's failed claim or blocker is the same work as this run's: the same run, the same agent id (a resumed
 * agent returns under a new run id), or a shared file. A run with no known file and another agent id is not the same work.
 */
export function sameWork(now: RunWork, older: RunWork): boolean {
  if (now.run === older.run) return true;
  if (now.agentId !== null && now.agentId === older.agentId) return true;
  for (const f of older.files) if (now.files.has(f)) return true;
  return false;
}

export interface Waived { run: string; agentType: string; items: Array<{ item: string; code: string; target: string }>; sessions: number }

/**
 * Every `sessions` folder this project's machine home may be filed under: one
 * per candidate segment of the root (#repo-id pathIdSegmentCandidates), so a
 * home a 9.0.0 install wrote under the other segment is searched too. Computes
 * only; creates nothing. Throws when there is no home directory.
 */
export function failedClaimSessionRoots(rootDir: string, opts: PathForOptions = {}): string[] {
  const override = opts.learningHome ?? process.env.PARADIGM_LEARNING_HOME;
  const base = override ? path.join(override, 'machine') : machineStateDir(opts);
  const out: string[] = [];
  for (const seg of pathIdSegmentCandidates(path.resolve(rootDir))) {
    const dir = path.join(base, seg, 'sessions');
    if (!out.includes(dir)) out.push(dir);
  }
  return out;
}

/**
 * Remove a run's failed claims from every session that holds them, in every
 * session folder of the project's machine home, newest claim first. Returns
 * what was removed, or null when no session has a failed claim for that run.
 * `opts.onSession` is told each session's folder name as it is waived.
 * The caller records the waiver. `terminal: false` (the waiver was not made
 * by a person at a terminal, review M5): the claims are moved to
 * `claims-waived`, so the Stop hook stops holding and keeps saying, as an
 * advisory, that they were waived away from a terminal.
 */
export function waiveFailedClaims(rootDir: string, run: string, opts: PathForOptions & { terminal?: boolean; onSession?: (session: string) => void } = {}): Waived | null {
  if (!/^r-[0-9a-f]{8}$/.test(run)) return null;
  const found: Array<{ session: string; file: string; mtime: number; had: string[]; mine: string[] }> = [];
  try {
    for (const dir of failedClaimSessionRoots(rootDir, opts)) {
      let names: string[] = [];
      try {
        names = fs.readdirSync(dir).filter((n) => /^[A-Za-z0-9_-]{1,80}$/.test(n)).slice(0, 500);
      } catch {
        continue;
      }
      for (const name of names) {
        const file = path.join(dir, name, 'claims-failed');
        const had = readFailedClaims(file);
        const mine = had.filter((l) => l.startsWith(`${run} `));
        if (mine.length === 0) continue;
        let mtime = 0;
        try { mtime = fs.statSync(file).mtimeMs; } catch { /* the mtime only orders the folders */ }
        found.push({ session: name, file, mtime, had, mine });
      }
    }
  } catch {
    return null;
  }
  if (found.length === 0) return null;
  found.sort((a, b) => b.mtime - a.mtime);
  const out: Waived = { run, agentType: '', items: [], sessions: 0 };
  for (const f of found) {
    out.sessions++;
    for (const l of f.mine) {
      const [, type, item, code, target] = l.split(' ');
      out.agentType = type;
      out.items.push({ item, code, target });
    }
    const sessionDir = path.dirname(f.file);
    if (opts.terminal === false) {
      try {
        appendStateFile(path.join(sessionDir, 'claims-waived'), `${f.mine.join('\n')}\n`, { root: rootDir });
      } catch { /* the override row still says how it was waived */ }
    }
    writeFailedClaims(f.file, f.had.filter((l) => !l.startsWith(`${run} `)));
    opts.onSession?.(f.session);
  }
  return out.items.length > 0 ? out : null;
}
