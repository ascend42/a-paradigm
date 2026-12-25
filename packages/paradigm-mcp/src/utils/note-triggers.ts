/**
 * #note-triggers: what makes a note fire, the one writer that validates it,
 * and the work-situation registry (Paradigm 9.0, spec F1; Loid memo 1).
 *
 * A note has a TRIGGER and a CONTEXT, and they are two things. The trigger is
 * matched by the machine: a file glob, a symbol, a medium, a work situation.
 * The context is one line the agent judges once the note is in front of it,
 * and answers `applied` or `na`. There is no free-text trigger.
 *
 * In this file:
 *   - DEFAULT_ROSTER and rosterAgentOf: which agent types receive notes;
 *   - the glob form a `file` trigger takes, and its matcher;
 *   - SITUATIONS: the closed registry. Every entry has a detector over the
 *     working tree and the branch (readWorkState). A situation with no
 *     detector cannot be a trigger, so nothing is added here without one;
 *   - mediumOfFile: a file's medium, from the project's file-class rules
 *     (#medium-map) when it is handed them and the shipped default otherwise;
 *     the start channel and the `schema-change` detector read it;
 *   - validateTrigger and writeNote / reviseNote: the ONE writer of a note's
 *     trigger. `paradigm_notebook_add`, `paradigm notebook add`,
 *     `paradigm upkeep` and the gated class promotion (#gated-promotion) all
 *     go through it. It says what each trigger item
 *     matched and refuses a trigger that matches nothing;
 *   - proposeTriggers: a dry-run report of triggers that could be derived for
 *     existing entries. It writes nothing.
 */

import { gitRead } from './safe-git.js';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { MEDIUMS, readSituations, type Medium } from '@a-company/purpose-core';
import type { SymbolIndex } from '@a-company/premise-core';
import type { NotebookEntry, NotebookProvenance, NoteTrigger, NoteTriggerKind } from '../types/notebooks.js';
import { hasRepoHome } from './learning-stores.js';
import { addNotebookEntry, isSafeNotebookAgentId, loadNotebookEntriesWithPaths } from './notebook-loader.js';
import { isExternalEntry } from './notebook-rank.js';
import { DEFAULT_ROSTER, type RosterAgent } from './roster.js';
import { isTestPath } from './test-path.js';
import { writeStateFile } from './safe-write.js';

// ── The roster ──

/**
 * The agent types that receive notes in 9.0 (Loid memo 6). Every other agent
 * stays installable and is handed nothing. The list itself lives in roster.ts
 * (#default-roster), the one source; it is re-exported here for its readers.
 */
export { DEFAULT_ROSTER, type RosterAgent };

/**
 * The notebook an agent type reads its notes from, or null when the type is
 * not on the roster: `paradigm:builder` and `builder` are `builder`;
 * `general-purpose`, `Explore` and any other name are null.
 */
export function rosterAgentOf(agentType: unknown): RosterAgent | null {
  if (typeof agentType !== 'string') return null;
  const bare = agentType.startsWith('paradigm:') ? agentType.slice('paradigm:'.length) : agentType;
  return (DEFAULT_ROSTER as readonly string[]).includes(bare) ? (bare as RosterAgent) : null;
}

// ── Globs ──

/** Characters a `file` trigger may hold: the characters of a path the brief index keys, plus `*` and `?`. */
const GLOB_CHARS = /^[A-Za-z0-9_@.+/[\]()#$~*?-]{1,200}$/;
/** `*.tsx` or `**\/*.tsx`: a class of files by extension, the one glob a user-home note may carry without a match in this repository. */
const EXTENSION_CLASS = /^(?:\*\*\/)?\*\.[A-Za-z0-9]{1,8}$/;

/** The most wildcards (`**\/`, `**`, `*`, `?`) one glob may hold, counted after repeated `**\/` is read as one. */
export const GLOB_WILDCARDS_MAX = 4;

/** `**\/**\/x` is `**\/x`: a repeated `**\/` adds nothing, so it is read as one. */
function collapseGlob(glob: string): string {
  return glob.replace(/(?:\*\*\/){2,}/g, '**/');
}

function wildcardCount(collapsed: string): number {
  let n = 0;
  for (let i = 0; i < collapsed.length; i++) {
    if (collapsed[i] === '?') n++;
    else if (collapsed[i] === '*') {
      n++;
      if (collapsed[i + 1] === '*') i += collapsed[i + 2] === '/' ? 2 : 1;
    }
  }
  return n;
}

/**
 * A glob this module accepts: from the repository root, forward slashes, no
 * `.` or `..` segment, at most 200 characters and at most GLOB_WILDCARDS_MAX
 * wildcards (N8: a glob is text a repository or a note supplies, and it is
 * matched against every file of the project). The medium map's globs
 * (`mediums.map` in config) pass through the same test.
 */
export function isNoteGlob(glob: unknown): glob is string {
  if (typeof glob !== 'string' || !GLOB_CHARS.test(glob)) return false;
  if (glob.startsWith('/') || glob.endsWith('/')) return false;
  if (glob.includes('***')) return false;
  if (wildcardCount(collapseGlob(glob)) > GLOB_WILDCARDS_MAX) return false;
  return !glob.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

export function isExtensionClassGlob(glob: string): boolean {
  return EXTENSION_CLASS.test(glob);
}

/** What globToRegExp returns: the one method its callers use. */
export interface GlobMatcher {
  test(file: string): boolean;
}

type GlobToken = { k: 'lit'; c: string } | { k: 'star' } | { k: 'one' } | { k: 'dirs' } | { k: 'any' };
/** A path longer than this matches nothing (a path the brief index keys is at most 400 characters). */
const GLOB_SUBJECT_MAX = 4000;

/**
 * The matcher of a note glob. `**\/` is zero or more folders, a trailing `**`
 * is anything below, `*` is anything inside one segment, `?` is one character
 * of a segment. Everything else is literal (`[id]` is a folder name, not a class).
 *
 * It is NOT a regular expression (N8: the pattern this used to build,
 * `(?:[^/]+/)*` once per `**\/`, took exponential time on a path that did not
 * match). The glob is read into tokens and the path is walked once, keeping
 * the set of tokens it can be at: time is the path's length times the glob's,
 * whatever the glob. The name is kept for its callers.
 */
export function globToRegExp(glob: string): GlobMatcher {
  const g = collapseGlob(String(glob)).slice(0, 400);
  const toks: GlobToken[] = [];
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        if (g[i + 2] === '/') {
          toks.push({ k: 'dirs' });
          i += 2;
        } else {
          toks.push({ k: 'any' });
          i += 1;
        }
      } else toks.push({ k: 'star' });
    } else if (c === '?') toks.push({ k: 'one' });
    else toks.push({ k: 'lit', c });
  }
  const n = toks.length;
  // State 2i: before token i. State 2i+1: inside a folder name of the `dirs` token i. State 2n: matched.
  const close = (set: Uint8Array): void => {
    for (let i = 0; i < n; i++) {
      if (set[2 * i] && (toks[i].k === 'star' || toks[i].k === 'dirs' || toks[i].k === 'any')) set[2 * i + 2] = 1;
    }
  };
  return {
    test(file: string): boolean {
      if (typeof file !== 'string' || file.length > GLOB_SUBJECT_MAX) return false;
      let cur = new Uint8Array(2 * n + 2);
      cur[0] = 1;
      close(cur);
      for (let p = 0; p < file.length; p++) {
        const ch = file[p];
        const slash = ch === '/';
        const next = new Uint8Array(2 * n + 2);
        let alive = false;
        for (let i = 0; i < n; i++) {
          const t = toks[i];
          if (cur[2 * i]) {
            if (t.k === 'lit') { if (t.c === ch) { next[2 * i + 2] = 1; alive = true; } }
            else if (t.k === 'one') { if (!slash) { next[2 * i + 2] = 1; alive = true; } }
            else if (t.k === 'star') { if (!slash) { next[2 * i] = 1; alive = true; } }
            else if (t.k === 'any') { next[2 * i] = 1; alive = true; }
            else if (!slash) { next[2 * i + 1] = 1; alive = true; }
          }
          if (cur[2 * i + 1]) {
            // inside a folder name of `**/`: more of the name, or the slash that ends it
            if (slash) next[2 * i] = 1;
            else next[2 * i + 1] = 1;
            alive = true;
          }
        }
        if (!alive) return false;
        close(next);
        cur = next;
      }
      return cur[2 * n] === 1;
    },
  };
}

// ── Mediums of files ──

/** One file-class rule of a project's medium map (`mediums.map` in `.paradigm/config.yaml`), compiled by #medium-map. */
export interface MediumFileRule {
  /** The glob as written, from the repository root. */
  glob: string;
  medium: Medium;
  re: GlobMatcher;
}

/**
 * The medium a file's outcome lives in, by path. `rules` are the project's
 * own file-class rules (#medium-map readMediumMap): the first that matches
 * wins. A file no rule matches, and every file when there are no rules, gets
 * the shipped default below: first match wins, and anything that is not a
 * known kind of file is `program`.
 */
export function mediumOfFile(file: string, rules?: readonly MediumFileRule[]): Medium {
  if (rules && rules.length > 0) {
    const p = file.replace(/\\/g, '/').replace(/^\.\//, '');
    for (const rule of rules) if (rule.re.test(p)) return rule.medium;
  }
  const f = `/${file.replace(/\\/g, '/').toLowerCase()}`;
  const base = f.slice(f.lastIndexOf('/') + 1);
  if (base === 'portal.yaml' || /\/(auth|gates?|permissions?|policies|rbac|acl)\//.test(f) || /(^|[.-])(auth|guard|policy)\.[a-z]+$/.test(base)) return 'access';
  if (/\.(sql|prisma)$/.test(base) || /\/(migrations?|schemas?|models?|entities|seeds?)\//.test(f) || /\.schema\.[a-z]+$/.test(base)) return 'record';
  if (/\.(tsx|jsx|vue|svelte|astro|css|scss|sass|less|html?)$/.test(base) || /\/(components|views|pages|screens|styles)\//.test(f)) return 'rendered';
  if (/\.(md|mdx|markdown|rst|txt)$/.test(base) || /\/docs?\//.test(f)) return 'document';
  if (/\/(notifications?|emails?|mailers?|messages?|logging)\//.test(f) || /(^|[.-])(logger|log)\.[a-z]+$/.test(base)) return 'message';
  if (/\/(uploads?|exports?|downloads?|reports?|assets)\//.test(f) || /\.(pdf|csv|png|jpe?g|gif|svg|zip)$/.test(base)) return 'file';
  return 'program';
}

// ── The working tree, as the detectors see it ──

export interface ChangedFile {
  /** Root-relative, forward slashes. */
  path: string;
  status: 'added' | 'modified' | 'deleted';
  /** Lines the change adds and removes, without the leading sign. Capped per file. */
  added: string[];
  removed: string[];
}

export interface WorkState {
  /** The branch name, or '' when detached or not a git repository. */
  branch: string;
  changed: ChangedFile[];
  /** The project's file-class rules, when detectWork was given them: the detectors read a file's medium through these. */
  mediumRules?: readonly MediumFileRule[];
}

const GIT_TIMEOUT_MS = 1500;
const DIFF_MAX_BYTES = 4 * 1024 * 1024;
const LINES_PER_FILE = 400;
const UNTRACKED_READ_FILES = 20;
const UNTRACKED_READ_BYTES = 64 * 1024;

function git(root: string, args: string[]): string | null {
  try {
    return gitRead(['-C', root, ...args], { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: DIFF_MAX_BYTES, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/**
 * The branch and the uncommitted change of the checkout at `root`: three git
 * calls (the branch, the status, one zero-context diff against HEAD), each
 * with a short timeout. Outside git, or when git fails, the state is empty and
 * no situation is detected. Read-only.
 */
export function readWorkState(root: string): WorkState {
  const branch = (git(root, ['symbolic-ref', '--short', '-q', 'HEAD']) ?? '').trim();
  const byPath = new Map<string, ChangedFile>();
  const file = (p: string, status: ChangedFile['status']): ChangedFile => {
    let f = byPath.get(p);
    if (!f) {
      f = { path: p, status, added: [], removed: [] };
      byPath.set(p, f);
    }
    return f;
  };
  const status = git(root, ['status', '--porcelain=v1', '-uall', '--no-renames']) ?? '';
  const untracked: string[] = [];
  for (const line of status.split('\n')) {
    if (line.length < 4) continue;
    const code = line.slice(0, 2);
    const p = line.slice(3).replace(/^"|"$/g, '');
    if (code === '??') {
      file(p, 'added');
      untracked.push(p);
    } else if (code.includes('D')) file(p, 'deleted');
    else if (code.includes('A')) file(p, 'added');
    else file(p, 'modified');
  }
  const diff = git(root, ['diff', 'HEAD', '-U0', '--no-color', '--no-renames', '--no-ext-diff']) ?? '';
  let current: ChangedFile | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(line);
      current = m ? file(m[1], 'modified') : null;
    } else if (!current || line.startsWith('+++') || line.startsWith('---')) {
      continue;
    } else if (line.startsWith('+')) {
      if (current.added.length < LINES_PER_FILE) current.added.push(line.slice(1));
    } else if (line.startsWith('-')) {
      if (current.removed.length < LINES_PER_FILE) current.removed.push(line.slice(1));
    }
  }
  // A new file is not in the diff against HEAD: its lines are all additions.
  for (const p of untracked.slice(0, UNTRACKED_READ_FILES)) {
    try {
      const abs = path.join(root, p);
      if (fs.statSync(abs).size > UNTRACKED_READ_BYTES) continue;
      file(p, 'added').added.push(...fs.readFileSync(abs, 'utf8').split('\n').slice(0, LINES_PER_FILE));
    } catch {
      // unreadable: the path alone is known
    }
  }
  return { branch, changed: [...byPath.values()] };
}

// ── The work-situation registry ──

export interface SituationSpec {
  id: string;
  /** What the detector looks for, in a sentence. Shown by the writer when the situation is used as a trigger. */
  detects: string;
  detect: (state: WorkState) => boolean;
}

const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const VERSION_LINE = /^\s*"?version"?\s*[:=]/;
const VERSION_MANIFESTS = new Set(['package.json', 'Cargo.toml', 'pyproject.toml']);
const LOCKFILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'Cargo.lock', 'go.sum', 'poetry.lock', 'uv.lock', 'Gemfile.lock', 'composer.lock', 'Package.resolved']);
const DEP_MANIFESTS = /^(go\.mod|Gemfile|composer\.json|Package\.swift|requirements[A-Za-z0-9._-]*\.txt)$/;
/** `"left-pad": "^1.3.0"`, `serde = "1"`, `requests>=2`: a dependency line, as opposed to a script or a description. */
const DEP_LINE = /^\s*"?[@A-Za-z0-9][@A-Za-z0-9/._-]*"?\s*(?:[:=]\s*["{]?\s*(?:[\^~<>=*]|\d|workspace:|file:|git|npm:|path|version)|[<>=~!]=?\s*\d)/;
const WAY_IN_LINE = /\.command\(\s*['"`]|\b(?:app|router|server|api|fastify|route)\.(?:get|post|put|patch|delete|all)\(\s*['"`]|@(?:Get|Post|Put|Patch|Delete)\(|\b(?:registerTool|server\.tool)\(/;

/**
 * The closed registry (spec F1). Each detector reads the uncommitted change
 * and the branch, so each is true only while that work is in the tree.
 */
export const SITUATIONS: readonly SituationSpec[] = Object.freeze([
  {
    id: 'release',
    detects: 'a version line changed in a package.json, Cargo.toml or pyproject.toml, or a VERSION file changed',
    detect: (s) => s.changed.some((f) => {
      const base = baseOf(f.path);
      if (base === 'VERSION' || base === 'version.txt') return true;
      return VERSION_MANIFESTS.has(base) && [...f.added, ...f.removed].some((l) => VERSION_LINE.test(l));
    }),
  },
  {
    id: 'dependency-change',
    detects: 'a lockfile changed, or a dependency line changed in a manifest',
    detect: (s) => s.changed.some((f) => {
      const base = baseOf(f.path);
      if (LOCKFILES.has(base) || DEP_MANIFESTS.test(base)) return true;
      return VERSION_MANIFESTS.has(base) && [...f.added, ...f.removed].some((l) => !VERSION_LINE.test(l) && DEP_LINE.test(l));
    }),
  },
  {
    id: 'schema-change',
    detects: 'a changed file whose medium is `record` (a migration, a schema, a model)',
    detect: (s) => s.changed.some((f) => mediumOfFile(f.path, s.mediumRules) === 'record'),
  },
  {
    id: 'new-way-in',
    detects: 'an added line that registers a CLI command, an HTTP route or an MCP tool',
    detect: (s) => s.changed.some((f) => !isTestPath(f.path) && f.added.some((l) => WAY_IN_LINE.test(l))),
  },
  {
    id: 'test-prune',
    detects: 'test files only lose lines or are deleted, and no test file gains one',
    detect: (s) => {
      const tests = s.changed.filter((f) => isTestPath(f.path));
      const loses = tests.some((f) => f.status === 'deleted' || f.removed.length > 0);
      return loses && !tests.some((f) => f.status !== 'deleted' && f.added.length > 0);
    },
  },
  {
    id: 'migration',
    detects: 'the branch is paradigm/migrate-* or paradigm/refactor-*',
    detect: (s) => /^paradigm\/(?:migrate|refactor)-/.test(s.branch),
  },
]);

export const SITUATION_IDS: readonly string[] = SITUATIONS.map((s) => s.id);

/** Folders whose files are tool state or build output, never the work a note is about. */
const NOT_WORK = /(^|\/)(\.paradigm|\.warpline|\.gnomon|\.git|\.claude|\.cursor|node_modules|dist|build|coverage)\//;

/**
 * A changed file that counts as work: a plain root-relative path that is not
 * Paradigm's own state (`.paradigm/**`, which hooks and tools write while a
 * session runs), another tool's state, or build output. Without this a
 * session whose only "change" is an event log starts every agent with its
 * `medium:program` notes (Loid's 9.0 review, I2).
 */
export function isWorkPath(rel: string): boolean {
  const p = String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.startsWith('/') || p.endsWith('/')) return false;
  if (p.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return false;
  return !NOT_WORK.test(p);
}

/**
 * The registry situations true of a working state, and the mediums of its
 * changed files. `rules` are the project's file-class rules (#medium-map):
 * with them a file's medium is the project's, without them the shipped default.
 * Only work files count ({@link isWorkPath}): tool state and build output
 * detect nothing and have no medium.
 */
export function detectWork(given: WorkState, rules?: readonly MediumFileRule[]): { situations: Set<string>; mediums: Set<Medium> } {
  const work: WorkState = { ...given, changed: given.changed.filter((f) => isWorkPath(f.path)) };
  const state: WorkState = rules && rules.length > 0 ? { ...work, mediumRules: rules } : work;
  const situations = new Set<string>();
  for (const spec of SITUATIONS) {
    try {
      if (spec.detect(state)) situations.add(spec.id);
    } catch {
      // a detector that throws detects nothing
    }
  }
  return { situations, mediums: new Set(state.changed.map((f) => mediumOfFile(f.path, state.mediumRules))) };
}

// ── Trigger items ──

/** `$flow/case-id` or `#component/case-id`: a recorded case (spec B2). */
const CASE_REF = /^([#$][A-Za-z0-9][A-Za-z0-9_.-]*)\/([a-z0-9][a-z0-9-]*)$/;
const TRIGGER_KINDS: readonly NoteTriggerKind[] = ['file', 'symbol', 'situation', 'medium'];
/** Most specific first: the order within a tier (spec F2). */
export const TRIGGER_SPECIFICITY: Readonly<Record<NoteTriggerKind, number>> = Object.freeze({ file: 0, symbol: 1, situation: 2, medium: 3 });
export const TRIGGER_ITEMS_MAX = 8;

export function triggerKindOf(item: NoteTrigger): NoteTriggerKind {
  return TRIGGER_KINDS.find((k) => k in item) ?? 'medium';
}

export function triggerValueOf(item: NoteTrigger): string {
  return String((item as Record<string, unknown>)[triggerKindOf(item)] ?? '');
}

/** `file:src/**\/*.ts`, `symbol:#checkout`, `medium:rendered`, `situation:release`: the form the CLI and a proposal take. */
export function parseTriggerSpec(spec: string): NoteTrigger | null {
  const at = spec.indexOf(':');
  if (at <= 0) return null;
  const kind = spec.slice(0, at).trim().toLowerCase();
  const value = spec.slice(at + 1).trim();
  if (!value || !(TRIGGER_KINDS as readonly string[]).includes(kind)) return null;
  return { [kind]: value } as NoteTrigger;
}

export function formatTriggerItem(item: NoteTrigger): string {
  return `${triggerKindOf(item)}:${triggerValueOf(item)}`;
}

/**
 * Read a trigger as stored or as a caller passed it: a list (or one item) of
 * one-key objects or `kind:value` strings. Items that are neither are
 * returned in `bad`, never dropped silently.
 */
export function readTrigger(value: unknown): { items: NoteTrigger[]; bad: string[] } {
  const items: NoteTrigger[] = [];
  const bad: string[] = [];
  if (value === undefined || value === null) return { items, bad };
  for (const raw of Array.isArray(value) ? value : [value]) {
    if (typeof raw === 'string') {
      const parsed = parseTriggerSpec(raw);
      if (parsed) items.push(parsed);
      else bad.push(raw.slice(0, 80));
      continue;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const keys = Object.keys(raw as object);
      const v = (raw as Record<string, unknown>)[keys[0]];
      if (keys.length === 1 && (TRIGGER_KINDS as readonly string[]).includes(keys[0]) && typeof v === 'string' && v.trim()) {
        items.push({ [keys[0]]: v.trim() } as NoteTrigger);
        continue;
      }
    }
    bad.push(JSON.stringify(raw)?.slice(0, 80) ?? String(raw));
  }
  return { items, bad };
}

/** True when an entry has at least one well-formed trigger item. A malformed trigger reads as none: the note is untriggered. */
export function hasTrigger(entry: Pick<NotebookEntry, 'trigger'>): boolean {
  return readTrigger(entry?.trigger).items.length > 0;
}

// ── Validation ──

export interface TriggerEnv {
  rootDir: string;
  /** The project's files, root-relative. */
  files: readonly string[];
  index: SymbolIndex;
  /** The note lives in the user home: an extension-class glob needs no match here. */
  userHome: boolean;
}

export interface TriggerItemReport {
  kind: NoteTriggerKind;
  value: string;
  ok: boolean;
  /** What the item matched, or why it is refused. One line. */
  says: string;
}

export interface TriggerReport {
  ok: boolean;
  items: NoteTrigger[];
  report: TriggerItemReport[];
}

function examples(files: readonly string[]): string {
  return files.length <= 2 ? files.join(', ') : `${files.slice(0, 2).join(', ')} and ${files.length - 2} more`;
}

/**
 * Check every item of a trigger against this repository and say what it
 * matched. `ok` is false when any item is refused or the list is empty or
 * malformed.
 *   file       a valid glob that matches at least one project file; a
 *              user-home note may also carry an extension-class glob
 *   symbol     a symbol the index holds, by its exact name
 *   medium     a member of MEDIUMS
 *   situation  a registry id, or a recorded case of a flow or component in the index
 */
export function validateTrigger(value: unknown, env: TriggerEnv): TriggerReport {
  const { items, bad } = readTrigger(value);
  const report: TriggerItemReport[] = bad.map((b) => ({ kind: 'file' as NoteTriggerKind, value: b, ok: false, says: 'not a trigger item: use file:<glob>, symbol:<#name>, medium:<name> or situation:<id>' }));
  if (items.length > TRIGGER_ITEMS_MAX) {
    report.push({ kind: triggerKindOf(items[0]), value: String(items.length), ok: false, says: `a trigger has at most ${TRIGGER_ITEMS_MAX} items` });
  }
  for (const item of items.slice(0, TRIGGER_ITEMS_MAX)) {
    const kind = triggerKindOf(item);
    const v = triggerValueOf(item);
    const say = (ok: boolean, says: string): void => {
      report.push({ kind, value: v.slice(0, 200), ok, says });
    };
    if (kind === 'file') {
      if (!isNoteGlob(v)) {
        say(false, 'not a glob from the repository root (forward slashes, no leading slash, no `..`; `*`, `**` and `?` only)');
        continue;
      }
      const re = globToRegExp(v);
      const hit = env.files.filter((f) => re.test(f));
      if (hit.length > 0) say(true, `matches ${hit.length} ${hit.length === 1 ? 'file' : 'files'}: ${examples(hit)}`);
      else if (env.userHome && isExtensionClassGlob(v)) say(true, 'an extension class (user-home note); matches no file in this repository');
      else say(false, env.userHome ? 'matches no file in this repository, and is not an extension class such as **/*.tsx' : 'matches no file in this repository');
    } else if (kind === 'symbol') {
      const entry = env.index.bySymbol.get(v);
      if (entry) say(true, `${entry.type} ${entry.symbol}, declared in ${entry.filePath}`);
      else say(false, 'not in the symbol index (write it with its prefix, as `paradigm_search` shows it)');
    } else if (kind === 'medium') {
      if ((MEDIUMS as readonly string[]).includes(v)) say(true, `a medium; fires at agent start when a changed file is ${v}`);
      else say(false, `not a medium: one of ${MEDIUMS.join(', ')}`);
    } else {
      const spec = SITUATIONS.find((s) => s.id === v);
      const ref = CASE_REF.exec(v);
      if (spec) say(true, `a work situation; its detector: ${spec.detects}`);
      else if (ref) {
        const entry = env.index.bySymbol.get(ref[1]);
        const found = entry ? readSituations(entry.data).situations.find((s) => s.id === ref[2]) : undefined;
        if (found) say(true, `a recorded case of ${ref[1]}; fires on the first read of a file of ${ref[1]}`);
        else say(false, entry ? `${ref[1]} has no situation "${ref[2]}"` : `${ref[1]} is not in the symbol index`);
      } else say(false, `not a work situation: one of ${SITUATION_IDS.join(', ')}, or a recorded case such as $flow/case-id`);
    }
  }
  return { ok: items.length > 0 && report.every((r) => r.ok), items, report };
}

// ── The one writer ──

/** A refusal of the validating writer. `lines` is what it says, one line per trigger item or rule. */
export class NoteWriteError extends Error {
  readonly lines: string[];
  constructor(message: string, lines: string[]) {
    super(message);
    this.name = 'NoteWriteError';
    this.lines = lines;
  }
}

export const NOTE_CONTEXT_MAX = 120;

export interface WriteNoteInput {
  agentId: string;
  /** One line: when the note applies. Judged by the agent. */
  context: string;
  snippet: string;
  concepts?: string[];
  tags?: string[];
  confidence?: number;
  /** A list of trigger items (one-key objects or `kind:value` strings). Absent: the note is untriggered. */
  trigger?: unknown;
  /** `global` is the user home, `project` the repository. */
  scope: 'global' | 'project';
  provenance?: NotebookProvenance;
  publishScope?: NotebookEntry['scope'];
  publishable?: boolean;
  parentId?: string;
  lineageType?: NotebookEntry['lineageType'];
  /** Whether a person chose the note's home (scoped learning S3). Stored as given. */
  home_source?: NotebookEntry['home_source'];
  /** The checkable-lesson cue a gated promotion carries from the journal entry. */
  cue?: string;
  /** Fields derived from the entry's id, computed inside the writer before its one write (addNotebookEntry `derive`). */
  derive?: (entry: NotebookEntry) => Partial<Pick<NotebookEntry, 'evidence'>> | undefined;
}

export interface WriteNoteResult {
  entry: NotebookEntry;
  filePath: string;
  /** Null for an untriggered note. */
  trigger: TriggerReport | null;
  /** What the writer says: one line per trigger item, or that the note is untriggered. */
  lines: string[];
}

export type WriteNoteEnv = Omit<TriggerEnv, 'userHome'>;

/** What the writer says about a note for an agent that is not on the default roster: activating the agent does not change it. */
export const NOT_HANDED_OVER = `written; not handed over: only ${DEFAULT_ROSTER.join(', ')} receive notes in 9.0`;

function reportLines(report: TriggerReport): string[] {
  return report.report.map((r) => `${r.ok ? 'ok     ' : 'refused'} ${r.kind}:${r.value}  ${r.says}`);
}

function oneLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function checkContext(context: string): string[] {
  if (!context) return ['refused context: empty; a note needs one line saying when it applies'];
  if (context.length > NOTE_CONTEXT_MAX) return [`refused context: ${context.length} characters; a triggered note's context is one line of ${NOTE_CONTEXT_MAX} or less`];
  return [];
}

/**
 * Add a note. With a trigger, every item is validated first (validateTrigger)
 * and the note is written only when all of them match something; the result
 * says what each matched. Without one the note is written untriggered: found
 * by search, never pushed. Throws NoteWriteError on a refusal, having written
 * nothing. An entry marked external cannot carry a trigger, and
 * `trigger_derived` cannot be set here (a migration proposes it).
 */
export function writeNote(input: WriteNoteInput, env: WriteNoteEnv): WriteNoteResult {
  if (!isSafeNotebookAgentId(input.agentId)) {
    throw new NoteWriteError('invalid agent id', [`refused agent: "${String(input.agentId).slice(0, 80)}" is not a plain id (lowercase letters, digits, "-" and "_")`]);
  }
  const provenance: NotebookProvenance = input.provenance ?? { source: 'manual', createdBy: input.agentId };
  const given = input.trigger !== undefined && input.trigger !== null && !(Array.isArray(input.trigger) && input.trigger.length === 0);
  const userHome = input.scope === 'global' || !hasRepoHome(env.rootDir);
  let report: TriggerReport | null = null;
  let context = String(input.context ?? '');
  if (given) {
    const refusals: string[] = [];
    if (isExternalEntry({ provenance })) refusals.push('refused trigger: an external (un-promoted) entry is never pushed, so it cannot carry a trigger');
    context = oneLine(context);
    refusals.push(...checkContext(context));
    report = validateTrigger(input.trigger, { ...env, userHome });
    if (!report.ok || refusals.length > 0) {
      throw new NoteWriteError('the note was not written', [...reportLines(report), ...refusals]);
    }
  }
  const { entry, filePath } = addNotebookEntry(
    input.agentId,
    {
      context,
      snippet: String(input.snippet ?? ''),
      provenance,
      // Stored only when a caller gave one: no default is invented (it used to be 0.7), and nothing orders by it.
      ...(typeof input.confidence === 'number' && Number.isFinite(input.confidence) ? { confidence: input.confidence } : {}),
      concepts: Array.isArray(input.concepts) ? input.concepts.map(String) : [],
      tags: Array.isArray(input.tags) ? input.tags.map(String) : [],
      ...(report ? { trigger: report.items } : {}),
      ...(input.publishScope ? { scope: input.publishScope } : {}),
      ...(input.publishable !== undefined ? { publishable: input.publishable } : {}),
      ...(input.parentId ? { parentId: input.parentId } : {}),
      ...(input.lineageType ? { lineageType: input.lineageType } : {}),
      ...(input.home_source ? { home_source: input.home_source } : {}),
      ...(typeof input.cue === 'string' && input.cue.trim() ? { cue: input.cue.trim() } : {}),
    },
    input.scope,
    env.rootDir,
    input.derive,
  );
  const lines = report ? reportLines(report) : ['untriggered: the note is found by search and is never pushed. Add a trigger to have it handed over.'];
  // Said plainly, whatever its trigger: the index compiles notes for the default roster only (#note-index).
  if (!(DEFAULT_ROSTER as readonly string[]).includes(input.agentId)) lines.push(NOT_HANDED_OVER);
  return { entry, filePath, trigger: report, lines };
}

export interface ReviseNoteChange {
  /** Replace the trigger. Validated like a new note's; confirms it (`trigger_derived` is cleared). */
  trigger?: unknown;
  /** With `trigger`: replace the context line (an untriggered note's context is often longer than a triggered note may carry). */
  context?: string;
  /** Keep the trigger as it is and clear `trigger_derived`. */
  confirmTrigger?: boolean;
  /** Replace the body. */
  snippet?: string;
  /** Mark the note retired: kept on disk, never pushed. */
  retire?: boolean;
}

/**
 * Revise an existing note in place, through the same checks as writeNote.
 * Called by `paradigm upkeep` when a person accepts a proposal and by
 * `paradigm notebook trigger` (a person giving an existing note a trigger),
 * both CLI commands; no MCP tool calls it. The entry is found by the `id` inside its file. Every other
 * field of the file is kept as it was. Throws NoteWriteError on a refusal.
 */
export function reviseNote(agentId: string, noteId: string, change: ReviseNoteChange, env: WriteNoteEnv): WriteNoteResult {
  const { entries, paths } = loadNotebookEntriesWithPaths(agentId, env.rootDir);
  const loaded = entries.get(noteId);
  const filePath = paths.get(noteId);
  if (!loaded || !filePath) throw new NoteWriteError('no such note', [`refused: ${agentId} has no note ${noteId.slice(0, 80)}`]);
  const stored = yaml.load(fs.readFileSync(filePath, 'utf8')) as NotebookEntry;
  let report: TriggerReport | null = null;
  const lines: string[] = [];
  if (change.trigger !== undefined) {
    const refusals: string[] = [];
    if (isExternalEntry(stored)) refusals.push('refused trigger: an external (un-promoted) entry is never pushed, so it cannot carry a trigger');
    const context = oneLine(typeof change.context === 'string' ? change.context : stored.context);
    refusals.push(...checkContext(context));
    report = validateTrigger(change.trigger, { ...env, userHome: loaded.readFrom !== 'project' || !hasRepoHome(env.rootDir) });
    if (!report.ok || refusals.length > 0) throw new NoteWriteError('the note was not changed', [...reportLines(report), ...refusals]);
    stored.trigger = report.items;
    stored.context = context;
    delete stored.trigger_derived;
    lines.push(...reportLines(report));
  } else if (change.confirmTrigger) {
    delete stored.trigger_derived;
    lines.push('trigger confirmed as it stands');
  }
  if (typeof change.snippet === 'string') {
    if (!change.snippet.trim()) throw new NoteWriteError('the note was not changed', ['refused body: empty']);
    stored.snippet = change.snippet;
    lines.push('body replaced');
  }
  if (change.retire) {
    stored.retired = true;
    stored.retired_at = new Date().toISOString();
    lines.push('retired: kept on disk, never pushed');
  }
  stored.updated = new Date().toISOString();
  writeStateFile(filePath, yaml.dump(stored, { lineWidth: 120, noRefs: true, sortKeys: false }), { root: env.rootDir });
  return { entry: { ...stored, home: loaded.home, readFrom: loaded.readFrom }, filePath, trigger: report, lines };
}

// ── Proposing triggers for existing entries (a dry run; nothing is written) ──

/** Words in an entry's concepts, tags or context that place it in a medium. A starting map, unsampled. */
const MEDIUM_WORDS: ReadonlyArray<readonly [Medium, RegExp]> = [
  ['rendered', /\b(css|tailwind|react|jsx|tsx|vue|svelte|swiftui|layout|ui|ux|component|typography|animation|responsive|design-system|html|styling)\b/],
  ['record', /\b(sql|sqlite|postgres|mysql|database|db|schema|migration|prisma|drizzle|orm|index(?:es)?|query)\b/],
  ['access', /\b(auth|authn|authz|permission|permissions|rbac|jwt|oauth|gate|gates|portal|acl|session-token)\b/],
  ['document', /\b(docs?|readme|changelog|markdown|documentation|copywriting|prose)\b/],
  ['message', /\b(log|logs|logging|logger|notification|notifications|email|commit-message|webhook)\b/],
  ['file', /\b(upload|uploads|export|exports|pdf|csv|image|images|download|asset|assets)\b/],
  ['program', /\b(cli|api|endpoint|server|runtime|hook|hooks|typescript|node|python|rust|swift|shell|bash|test|tests|testing|vitest|jest|build|ci)\b/],
];

/**
 * The mediums a keyword may derive a trigger for, and only in a project's note. A user-home note
 * (no project) takes no keyword medium at all: its words are not a place it fires. Other mediums are
 * named by hand (`paradigm notebook trigger`), never by a guess from a word.
 */
export const KEYWORD_MEDIUMS_KEPT: readonly Medium[] = ['rendered', 'access'];

const PATH_TOKEN = /[A-Za-z0-9_@.+\-/[\]()]+\.[A-Za-z0-9]{1,8}\b/g;
const SYMBOL_TOKEN = /(?:^|[\s(`'"])([#$^!~][a-z][a-z0-9-]{1,60})\b/g;

export interface TriggerProposal {
  agent: string;
  id: string;
  /** Where the entry lives. */
  home: 'repo' | 'user';
  /** The trigger a migration would write, with `trigger_derived: true`. */
  propose: NoteTrigger[];
  /** How it was derived: a path the entry names, a file name found once in the repository, a symbol it names, or its technology words. */
  by: 'path' | 'basename' | 'symbol' | 'keyword';
}

export interface TriggerProposalReport {
  agents: string[];
  /** Entries read (external, retired and already-triggered ones are counted apart). */
  read: number;
  alreadyTriggered: number;
  skipped: number;
  proposals: TriggerProposal[];
  /** Entries no trigger could be derived for: left untriggered, nothing invented. */
  none: number;
  /** Of `none`, the entries whose words named a medium the keyword rule does not take here (a user-home note, or a project note outside rendered and access). */
  withheld: number;
  byKind: Record<'file' | 'symbol' | 'medium', number>;
}

/**
 * For the notes of the roster agents (or `agents`), say which trigger could be
 * derived from the entry's own words: a path or symbol it names that resolves
 * in this repository becomes `file` or `symbol`; otherwise technology words in
 * its concepts, tags or context become one `medium`. An entry that yields
 * neither is counted and left alone. Reads only; `paradigm migrate` applies
 * the result in phase 5, marking each `trigger_derived`.
 */
export function proposeTriggers(env: WriteNoteEnv, opts: { agents?: readonly string[] } = {}): TriggerProposalReport {
  const agents = [...(opts.agents ?? DEFAULT_ROSTER)].filter(isSafeNotebookAgentId);
  const fileSet = new Set(env.files);
  const byBase = new Map<string, string[]>();
  for (const f of env.files) {
    const b = baseOf(f);
    byBase.set(b, [...(byBase.get(b) ?? []), f]);
  }
  const out: TriggerProposalReport = { agents, read: 0, alreadyTriggered: 0, skipped: 0, proposals: [], none: 0, withheld: 0, byKind: { file: 0, symbol: 0, medium: 0 } };
  for (const agent of agents) {
    const { entries } = loadNotebookEntriesWithPaths(agent, env.rootDir);
    for (const entry of [...entries.values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))) {
      out.read++;
      if (isExternalEntry(entry) || entry.retired === true) {
        out.skipped++;
        continue;
      }
      if (hasTrigger(entry)) {
        out.alreadyTriggered++;
        continue;
      }
      const home = entry.readFrom === 'project' ? 'repo' : 'user';
      const text = `${String(entry.context ?? '')}\n${String(entry.snippet ?? '').slice(0, 20_000)}`;
      const propose: NoteTrigger[] = [];
      let by: TriggerProposal['by'] | null = null;
      for (const raw of text.match(PATH_TOKEN) ?? []) {
        const token = raw.replace(/^[(\[]+/, '').replace(/^\.\//, '');
        let hit: string | undefined;
        if (fileSet.has(token) && isNoteGlob(token)) {
          hit = token;
          by = by ?? 'path';
        } else if (!token.includes('/')) {
          const same = byBase.get(token) ?? [];
          if (same.length === 1 && isNoteGlob(same[0])) {
            hit = same[0];
            by = by ?? 'basename';
          }
        }
        if (hit && !propose.some((p) => 'file' in p && p.file === hit) && propose.length < 3) propose.push({ file: hit });
      }
      for (const m of text.matchAll(SYMBOL_TOKEN)) {
        if (env.index.bySymbol.has(m[1]) && !propose.some((p) => 'symbol' in p && p.symbol === m[1]) && propose.length < 3) {
          propose.push({ symbol: m[1] });
          by = by ?? 'symbol';
        }
      }
      if (propose.length === 0) {
        const words = [...(Array.isArray(entry.concepts) ? entry.concepts : []), ...(Array.isArray(entry.tags) ? entry.tags : []), String(entry.context ?? '')]
          .join(' ').toLowerCase();
        const scores = MEDIUM_WORDS.map(([medium, re]) => ({ medium, n: (words.match(new RegExp(re.source, 'g')) ?? []).length }))
          .filter((s) => s.n > 0)
          .sort((a, b) => b.n - a.n);
        // Two mediums named equally often: the words do not say which, so nothing is proposed.
        // `program` is never proposed from words: it is the medium of every file with no other,
        // so a derived `medium:program` note would start with nearly every run. Its words still
        // count against the others, so a note about tests is not pushed into another medium.
        if (scores.length > 0 && scores[0].medium !== 'program' && (scores.length === 1 || scores[0].n > scores[1].n)) {
          if (home === 'repo' && KEYWORD_MEDIUMS_KEPT.includes(scores[0].medium)) {
            propose.push({ medium: scores[0].medium });
            by = 'keyword';
          } else {
            out.withheld++;
          }
        }
      }
      if (propose.length === 0 || !by) {
        out.none++;
        continue;
      }
      for (const p of propose) out.byKind[triggerKindOf(p) as 'file' | 'symbol' | 'medium']++;
      out.proposals.push({ agent, id: String(entry.id), home, propose, by });
    }
  }
  return out;
}
