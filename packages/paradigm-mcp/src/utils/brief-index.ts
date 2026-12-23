/**
 * #brief-index: the compiled brief index. It lives in the per-repo MACHINE
 * home, `<machine home keyed by the root's real-path hash>/brief/`
 * (#session-state: machineBriefDir), never in the repository.
 *
 * Why not in the repository (9.0, reviews H1, N1, N9): the Read hook prints
 * index text into the model's context, and a start brief copies it into a
 * prompt. While the index sat in `.paradigm/.brief/`, a clone could ship
 * entries and an agent could write them; a nonce in the header authenticated
 * the header and nothing below it. Outside the workspace there is nothing to
 * authenticate: an index found in the machine home at the folder of this real
 * root, whose header names this real root, was built by this machine. NOTHING
 * under `<root>/.paradigm/.brief/` is read; removeLegacyBriefDir (called by
 * reindex) removes that folder when it is a real folder inside the root, and
 * leaves and reports a link.
 *
 * The Read hook fires on every Read, so it starts no process to find a
 * file's brief. `paradigm reindex` (and the MCP reindex) render every source
 * file's brief once and store the finished hook line here; the hook looks one
 * up by path.
 *
 * Layout (the folder is made 0700):
 *   index             the header, written LAST. Line 1 `paradigm-brief-index 1`,
 *                     line 2 `root <physical root, forward slashes>`, then
 *                     `built`, `entries`, `from`, `description` lines. A
 *                     reader uses the index only when line 2 is the real path
 *                     of the root it asked for. Its mtime is set to the moment
 *                     the build STARTED, so a shell `[ file -nt index ]` means
 *                     "changed since the scan".
 *   f/<path>.b        one entry per source file that has something to say,
 *                     at the file's own root-relative path. Line 1 is the
 *                     meta line (`brief-entry 1 kind=… chars=N …`, fixed words
 *                     and integers), line 2 the complete PreToolUse hook JSON,
 *                     line 3 (9.0 slice 4.2, only when there is something)
 *                     `items <json>`: the traps and checks the text shows and
 *                     the file's obligations with their keys, which the start
 *                     brief turns into checklist items. Read by node only:
 *                     the hook reads two lines.
 *   symbols.tsv       `<#component>\t<file>` for the start brief, read by node only.
 *
 * Why a mirror of the tree and not one line-oriented file: the lookup is one
 * `[ -f ]` test and two `read` builtins, with no grep, no hash and no JSON
 * parsing in the shell, so a Read of a file with no entry costs no process
 * at all. One file with every brief would be megabytes to grep on each Read
 * (BSD grep manages a few hundred MB/s) and a hash-named layout needs a
 * process to hash the path.
 *
 * What a stale or partial index does: every entry is written whole (temp
 * file, then rename), so the hook never prints half an entry. A build that
 * dies leaves entries of two generations beside the previous header, each a
 * true statement about the scan it came from; the header's time is the older
 * one, so any file changed since is flagged by the hook as changed after the
 * scan. With no header the hook is silent. A file with no entry and not newer
 * than the header was scanned and had nothing to say: silence.
 *
 * Kinds: `full` (the text carries edges, traps or checks) and `none` (the one
 * line "No ledger entry covers <file>", only for code files). A file a
 * component names that has no edge, trap or check gets no entry.
 *
 * The entry body is JSON with every `"` and `\` of the text written as
 * `\u0022` and `\u005c`. The body therefore holds no literal quote, and the
 * hook refuses an entry whose body has one: a hand-made entry cannot close
 * the string and add a field (a permission decision) to the hook object.
 *
 * Kept from the in-repository design, as depth: a build is refused when
 * `.paradigm` is a symbolic link (the project is not the folder it says it
 * is) or the index folder or its `f` is one; every write goes through
 * #safe-write; a symbolic link found below `f/` is unlinked (the link itself,
 * never what it points at) and readers refuse an entry that is a link or has
 * one on its path; the list of stale entries is regular files ending `.b`
 * found without following a link, and only files on that list are removed; an
 * entry whose write fails is removed, so an older text never outlives the
 * scan that replaced it (N1b).
 */

import * as fs from 'fs';
import * as path from 'path';
import { loadImportEdges } from './import-edges-store.js';
import { listProjectFiles } from './project-files.js';
import { isTestPath } from './test-path.js';
import { buildBrief, briefMetaLine, type BriefItemData, type LedgerPushMeta } from './brief.js';
import type { LedgerSliceContext } from './ledger-slice.js';
import { log } from './mcp-logger.js';
import { atomicWrite, isInside, linkOnPath, listRegularFiles, safeMkdir, safeRemoveFile, safeRemoveLink } from './safe-write.js';
import { ensurePrivateDir, machineBriefDir, machineHomeOrNull, physicalRoot } from './session-state.js';
import type { PathForOptions } from './learning-stores.js';
import { safeRemoveDir } from './safe-write.js';

/** Where the index was before 9.0's second review, root-relative. Never read; removeLegacyBriefDir removes it. */
export const LEGACY_BRIEF_INDEX_DIR = '.paradigm/.brief';
export const BRIEF_INDEX_VERSION = 1;
export const BRIEF_INDEX_FIRST_LINE = `paradigm-brief-index ${BRIEF_INDEX_VERSION}`;
/** Entries beyond this are left out, files with traps or checks kept first. */
export const BRIEF_INDEX_MAX_ENTRIES = 20_000;
const ENTRY_SUFFIX = '.b';
const ENTRY_FIRST_WORDS = `brief-entry ${BRIEF_INDEX_VERSION}`;
export const BRIEF_HOOK_PREFIX = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"';
export const BRIEF_HOOK_SUFFIX = '"}}';
/**
 * The longest hook line (line 2 of an entry) an entry may hold, in characters.
 * The Read hook prints the line as it is and refuses a longer one (the same
 * number in claude-code-team-gate.sh), so a longer one is never written.
 */
export const BRIEF_ENTRY_LINE_MAX = 4000;
const ITEMS_WORD = 'items ';
const ITEMS_LINE_MAX = 64 * 1024;

/**
 * A path the index may hold: the characters the renderer shows as a plain
 * name, less `:`, `^` and `!` (no meaning in a path; `:` cannot be in a file
 * name on Windows). The hook tests the same set before it builds a file name.
 */
const BRIEF_PATH = /^[A-Za-z0-9_@.+/[\]()#$~-]{1,400}$/;

/** What the edit hook does not count as source: docs and config by extension, `docs/`, `.paradigm/`. */
const NOT_SOURCE_EXT = /\.(md|markdown|yaml|yml|json|txt|purpose)$/;
/** Extensions that get the "no ledger entry covers this file" line. Anything else is shown only when it has content. */
const CODE_EXT = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'rb', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php',
  'scala', 'dart', 'vue', 'svelte', 'astro', 'sh', 'bash', 'zsh', 'sql', 'ex', 'exs', 'lua', 'm', 'mm',
]);

export type BriefKind = 'full' | 'none';

/** A root-relative path the index can key: plain characters, no `.` or `..` segment, not absolute. */
export function isBriefPath(rel: string): boolean {
  if (!BRIEF_PATH.test(rel) || rel.startsWith('/') || rel.endsWith('/')) return false;
  return !rel.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

/** A file the Read and edit hooks treat as source, and that is not a test. */
export function isBriefSource(rel: string): boolean {
  if (!isBriefPath(rel) || NOT_SOURCE_EXT.test(rel)) return false;
  if (`/${rel}`.includes('/docs/') || `/${rel}`.includes('/.paradigm/')) return false;
  return !isTestPath(rel);
}

function extOf(rel: string): string {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** The index folder of `rootDir`, in the machine home. Throws when there is no machine home outside the project. */
export function briefIndexDir(rootDir: string, opts: PathForOptions = {}): string {
  return machineBriefDir(rootDir, opts);
}

function entryPath(rootDir: string, rel: string, opts: PathForOptions = {}): string {
  return path.join(briefIndexDir(rootDir, opts), 'f', ...`${rel}${ENTRY_SUFFIX}`.split('/'));
}

/** The hook JSON for a text, with no literal `"` or `\` inside the string (see the file comment). */
export function briefHookLine(text: string): string {
  const body = JSON.stringify(text).slice(1, -1).replace(/\\"/g, '\\u0022').replace(/\\\\/g, '\\u005c');
  return `${BRIEF_HOOK_PREFIX}${body}${BRIEF_HOOK_SUFFIX}`;
}

function entryMetaLine(kind: BriefKind, meta: LedgerPushMeta): string {
  return briefMetaLine(meta, `${ENTRY_FIRST_WORDS} kind=${kind}`);
}

export interface BriefIndexBuild {
  /** Entries in the index after this build. */
  entries: number;
  full: number;
  none: number;
  /** Source files looked at. */
  files: number;
  /** Entry files written (new or changed) and removed in this run. */
  written: number;
  removed: number;
  /** Entries left out by BRIEF_INDEX_MAX_ENTRIES. */
  truncated: number;
  description: boolean;
  ms: number;
  /**
   * Set when the build was refused and nothing was written or removed: why,
   * in words a doctor row can show ("brief index refused: <why>").
   */
  refused?: string;
  /** What reindex did with a `.paradigm/.brief` left in the repository: removed, or a link it left alone. */
  legacy?: 'removed' | 'link-left';
}

export interface CompileBriefIndexOptions extends PathForOptions {
  /** The project file list, when the caller already has it. */
  files?: readonly string[];
  /** Add each owning component's description line. Default: PARADIGM_BRIEF_DESCRIPTION=on. */
  includeDescription?: boolean;
  maxEntries?: number;
  now?: Date;
}

/**
 * Why the brief index of `rootDir` may not be built, or null when it may:
 * `.paradigm` is a symbolic link or not a folder (the project is not the
 * folder it says it is), there is no machine home outside the project, or the
 * index folder or its `f` is a symbolic link or something other than a folder.
 */
export function briefIndexRefusal(rootDir: string, opts: PathForOptions = {}): string | null {
  const root = path.resolve(rootDir);
  try {
    const st = fs.lstatSync(path.join(root, '.paradigm'));
    if (st.isSymbolicLink()) return '.paradigm is a symbolic link';
    if (!st.isDirectory()) return '.paradigm is not a folder';
  } catch {
    // not there yet: nothing of the project's can be a link
  }
  const home = machineHomeOrNull(root, opts);
  if (!home) return 'there is no machine home outside the project (no home directory, or a learning home configured inside the project)';
  const dir = path.join(home, 'brief');
  for (const [p, what] of [[dir, 'the index folder'], [path.join(dir, 'f'), 'the index folder f']] as const) {
    try {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) return `${what} in the machine home is a symbolic link`;
      if (!st.isDirectory()) return `${what} in the machine home is not a folder`;
    } catch {
      // not there yet: made by the build
    }
  }
  return null;
}

/**
 * Unlink every symbolic link below `<dir>/<rel>` (the link itself; nothing is
 * followed and nothing it points at is touched). Returns how many.
 */
function unlinkLinksBelow(dir: string, rel: string, max = 200_000): number {
  let n = 0;
  let seen = 0;
  const walk = (d: string): void => {
    let names: fs.Dirent[];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      if (++seen > max) return;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) {
        if (safeRemoveLink(p, { root: dir })) n++; // left when refused: readers refuse it
      } else if (e.isDirectory()) walk(p);
    }
  };
  walk(path.join(dir, ...rel.split('/')));
  return n;
}

export type LegacyBriefDir = 'absent' | 'removed' | 'link-left' | 'left';

/**
 * Remove `<root>/.paradigm/.brief`, where the index was before it moved to
 * the machine home. Removed only when it is a real directory whose real path
 * is inside the real root and `.paradigm` is not a link; a symbolic link (at
 * `.paradigm` or at `.brief`) is left where it is and reported. The removal
 * unlinks links inside the folder and follows none.
 */
export function removeLegacyBriefDir(rootDir: string): LegacyBriefDir {
  const root = path.resolve(rootDir);
  const dir = path.join(root, ...LEGACY_BRIEF_INDEX_DIR.split('/'));
  try {
    let st: fs.Stats;
    try { st = fs.lstatSync(dir); } catch { return 'absent'; }
    if (st.isSymbolicLink() || fs.lstatSync(path.join(root, '.paradigm')).isSymbolicLink()) return 'link-left';
    if (!st.isDirectory()) return 'left';
    const realRoot = fs.realpathSync(root);
    const realDir = fs.realpathSync(dir);
    if (realDir === realRoot || !isInside(realDir, realRoot)) return 'left';
    return safeRemoveDir(dir, { root }) ? 'removed' : 'left';
  } catch (e) {
    log.component('#brief-index').warn('The old in-repository brief folder could not be removed', { error: (e as Error)?.message ?? String(e) });
    return 'left';
  }
}

function pruneEmptyDirs(dir: string, stopAt: string): void {
  for (let d = dir; d.startsWith(stopAt) && d !== stopAt; d = path.dirname(d)) {
    try {
      if (!safeRemoveDir(d, { root: stopAt, emptyOnly: true })) return;
    } catch {
      return;
    }
  }
}

/**
 * Render and store the brief of every source file that has something to
 * say. Incremental: an entry whose text did not change is not rewritten, and
 * entries of files that are gone or now have nothing to say are removed.
 * Reads the persisted import scan and never builds one.
 */
export function compileBriefIndex(ctx: LedgerSliceContext, opts: CompileBriefIndexOptions = {}): BriefIndexBuild {
  const started = opts.now ?? new Date();
  const t0 = Date.now();
  const root = path.resolve(ctx.rootDir);
  const description = opts.includeDescription ?? process.env.PARADIGM_BRIEF_DESCRIPTION === 'on';
  const maxEntries = Math.max(1, Math.trunc(opts.maxEntries ?? BRIEF_INDEX_MAX_ENTRIES));

  // Before anything is rendered, written or removed (see the file comment).
  const refused = briefIndexRefusal(root, opts);
  if (refused) {
    log.component('#brief-index').warn('The brief index was not built: nothing written, nothing removed', { why: refused });
    return { entries: 0, full: 0, none: 0, files: 0, written: 0, removed: 0, truncated: 0, description, ms: Date.now() - t0, refused };
  }
  // The index folder, in the machine home: owner-only. Every path below is relative to it.
  const dir = ensurePrivateDir(briefIndexDir(root, opts));

  const files = (opts.files ?? listProjectFiles(root).files).filter(isBriefSource);
  interface Pending { rel: string; kind: BriefKind; rank: number; content: string; owners: string[] }
  const pending: Pending[] = [];
  for (const rel of files) {
    let brief;
    try {
      brief = buildBrief(ctx, { file: rel, channel: 'read', includeDescription: description });
    } catch (e) {
      log.component('#brief-index').warn('A brief could not be rendered', { file: rel, error: (e as Error)?.message ?? String(e) });
      continue;
    }
    if (!brief) continue;
    const { meta, slice } = brief;
    // A situation is something to say even when the ledger part has no edge, trap or check.
    const hasContent = meta.slice === 'full' || meta.dropped > 0 || (meta.situations ?? 0) > 0;
    let kind: BriefKind;
    if (hasContent) kind = 'full';
    else if (meta.owner !== 'explicit' && CODE_EXT.has(extOf(rel))) kind = 'none';
    else continue;
    // What to keep first when the index is capped: own traps and checks, then a dependency's traps, then edges, then the one-liner.
    const rank = kind === 'none' ? 3 : meta.traps + meta.checks > 0 ? 0 : meta.depTraps > 0 ? 1 : 2;
    const owners = meta.owner === 'explicit' ? (slice.owners ?? [slice.symbol]) : [];
    const items = brief.items.traps.length + brief.items.obligations.length + brief.items.checks.length > 0 ? `${ITEMS_WORD}${JSON.stringify(brief.items)}\n` : '';
    const hookLine = briefHookLine(brief.text);
    if (hookLine.length > BRIEF_ENTRY_LINE_MAX) {
      log.component('#brief-index').warn('A brief is longer than the Read hook prints; no entry was written for it', { file: rel, chars: hookLine.length, max: BRIEF_ENTRY_LINE_MAX });
      continue;
    }
    pending.push({ rel, kind, rank, content: `${entryMetaLine(kind, meta)}\n${hookLine}\n${items}`, owners });
  }
  let truncated = 0;
  let kept = pending;
  if (pending.length > maxEntries) {
    kept = [...pending].sort((a, b) => a.rank - b.rank || (a.rel < b.rel ? -1 : 1)).slice(0, maxEntries);
    truncated = pending.length - kept.length;
  }

  const fRel = 'f';
  safeMkdir(dir, fRel);
  // A link below f/ is never an entry and never a folder of entries: the link itself goes.
  const unlinked = unlinkLinksBelow(dir, fRel);
  if (unlinked > 0) log.component('#brief-index').warn('Symbolic links were found in the brief index and unlinked', { count: unlinked });
  const fDir = path.join(dir, 'f');
  // Regular files ending `.b`, found without following a link: the only files a build may remove.
  const stale = new Set(listRegularFiles(dir, fRel, (name) => name.endsWith(ENTRY_SUFFIX)));
  // Entry folders already walked from the root with no link found, so an unchanged entry costs one lstat.
  const plainDirs = new Set<string>();
  const entryIsPlain = (name: string): boolean => {
    const slash = name.lastIndexOf('/');
    const dirRel = slash < 0 ? fRel : `${fRel}/${name.slice(0, slash)}`;
    if (!plainDirs.has(dirRel)) {
      if (linkOnPath(dir, dirRel)) return false;
      plainDirs.add(dirRel);
    }
    try {
      return !fs.lstatSync(path.join(fDir, ...name.split('/'))).isSymbolicLink();
    } catch {
      return true; // absent
    }
  };
  let written = 0;
  const symbols = new Map<string, string[]>();
  let full = 0;
  for (const p of kept) {
    const name = `${p.rel}${ENTRY_SUFFIX}`;
    stale.delete(name);
    const file = path.join(fDir, ...name.split('/'));
    if (!entryIsPlain(name)) {
      log.component('#brief-index').warn('A brief entry was not written: a symbolic link is on its path', { file: p.rel });
      continue;
    }
    let same = false;
    try {
      same = fs.readFileSync(file, 'utf8') === p.content;
    } catch {
      // absent
    }
    if (!same) {
      try {
        atomicWrite(dir, `${fRel}/${name}`, p.content);
        written++;
      } catch (e) {
        // A path that is now a folder, a name too long for the file system: no entry, the hook stays silent for it.
        // The entry of an earlier scan must not outlive this one (N1b): it is removed.
        const gone = safeRemoveFile(dir, `${fRel}/${name}`);
        log.component('#brief-index').warn('A brief entry could not be written', { file: p.rel, error: (e as Error)?.message ?? String(e), ...(gone ? { removedOlderEntry: true } : {}) });
        continue;
      }
    }
    if (p.kind === 'full') {
      full++;
      for (const owner of p.owners) {
        const list = symbols.get(owner) ?? [];
        if (list.length < 3) list.push(p.rel);
        symbols.set(owner, list);
      }
    }
  }
  let removed = 0;
  for (const name of stale) {
    const file = path.join(fDir, ...name.split('/'));
    if (!safeRemoveFile(dir, `${fRel}/${name}`)) continue; // left for the next build
    removed++;
    pruneEmptyDirs(path.dirname(file), fDir);
  }

  const symbolLines = [...symbols.entries()].flatMap(([sym, list]) => list.map((f) => `${sym}\t${f}`));
  atomicWrite(dir, 'symbols.tsv', symbolLines.length > 0 ? `${symbolLines.join('\n')}\n` : '');

  const edges = loadImportEdges(root, { build: false });
  const header = [
    BRIEF_INDEX_FIRST_LINE,
    `root ${physicalRoot(root)}`,
    `built ${started.toISOString()}`,
    `entries ${kept.length} full ${full} none ${kept.length - full}`,
    `from files=${files.length} purpose=${ctx.aggregation.purposeFiles.length} import-edges=${edges ? edges.generatedAt : 'absent'}`,
    `description ${description ? 'on' : 'off'}`,
    ...(truncated > 0 ? [`truncated ${truncated}`] : []),
  ];
  const headerFile = path.join(dir, 'index');
  atomicWrite(dir, 'index', `${header.join('\n')}\n`);
  try {
    fs.utimesSync(headerFile, started, started);
  } catch {
    // the write time stands: a file changed during the build then reads as fresh
  }
  return { entries: kept.length, full, none: kept.length - full, files: files.length, written, removed, truncated, description, ms: Date.now() - t0 };
}

export interface BriefIndexHeader {
  /** The physical project root the index was built for. */
  root: string;
  built: string;
  /** The header's mtime: the moment the build started. */
  builtMs: number;
  entries: number;
  full: number;
  none: number;
  description: boolean;
  /** The `from` line as written: file and .purpose counts and the import scan's time. */
  from: string;
  truncated: number;
}

/**
 * The header, or null when there is no usable index: none in the machine
 * home, a header file that is a link, or a header whose root is not the real
 * path of `rootDir` (an index built for another folder is not this one's).
 */
export function readBriefIndexHeader(rootDir: string, opts: PathForOptions = {}): BriefIndexHeader | null {
  try {
    const dir = briefIndexDir(rootDir, opts);
    const file = path.join(dir, 'index');
    if (fs.lstatSync(dir).isSymbolicLink()) return null;
    const st = fs.lstatSync(file);
    if (!st.isFile()) return null;
    const lines = fs.readFileSync(file, 'utf8').slice(0, 8192).split('\n');
    if (lines[0] !== BRIEF_INDEX_FIRST_LINE || lines[1] !== `root ${physicalRoot(rootDir)}`) return null;
    const line = (word: string): string => lines.find((l) => l.startsWith(`${word} `))?.slice(word.length + 1) ?? '';
    const counts = /^(\d+) full (\d+) none (\d+)$/.exec(line('entries'));
    return {
      root: lines[1].slice(5),
      built: line('built'),
      builtMs: st.mtimeMs,
      entries: Number(counts?.[1] ?? 0),
      full: Number(counts?.[2] ?? 0),
      none: Number(counts?.[3] ?? 0),
      description: line('description') === 'on',
      from: line('from'),
      truncated: Number(line('truncated')) || 0,
    };
  } catch {
    return null;
  }
}

export interface BriefEntry {
  kind: BriefKind;
  chars: number;
  /** The meta line as stored. */
  meta: string;
  /** The stored hook JSON line. */
  json: string;
  /** The brief text itself. */
  text: string;
  /** The entry's item material (line 3), or empty lists when it has none or the line is not in the stored shape. */
  items: BriefItemData;
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** Line 3 of an entry, read strictly: strings of bounded length, lists of bounded size. Anything else is dropped. */
function readItems(line: string | undefined): BriefItemData {
  const out: BriefItemData = { traps: [], obligations: [], total: 0, checks: [] };
  if (!line?.startsWith(ITEMS_WORD) || line.length > ITEMS_LINE_MAX) return out;
  try {
    const raw = JSON.parse(line.slice(ITEMS_WORD.length)) as Record<string, unknown>;
    for (const t of Array.isArray(raw.traps) ? raw.traps.slice(0, 12) : []) {
      const text = str((t as Record<string, unknown>)?.text, 500);
      const from = str((t as Record<string, unknown>)?.from, 160);
      if (text) out.traps.push({ ...(from ? { from } : {}), text });
    }
    for (const o of Array.isArray(raw.obligations) ? raw.obligations.slice(0, 20) : []) {
      const key = str((o as Record<string, unknown>)?.key, 400);
      const text = str((o as Record<string, unknown>)?.text, 400);
      const mediums = (Array.isArray((o as Record<string, unknown>)?.mediums) ? ((o as Record<string, unknown>).mediums as unknown[]) : [])
        .filter((m): m is string => typeof m === 'string' && /^[a-z]{1,16}$/.test(m)).slice(0, 8);
      if (key && text) out.obligations.push({ key, text, ...(mediums.length > 0 ? { mediums } : {}) });
    }
    for (const c of Array.isArray(raw.checks) ? raw.checks.slice(0, 5) : []) {
      const check = str(c, 200);
      if (check) out.checks.push(check);
    }
    out.total = Math.max(out.obligations.length, Math.min(Math.trunc(Number(raw.total)) || 0, 100_000));
  } catch {
    // not the stored shape: no items
  }
  return out;
}

/** One stored entry, checked the way the hook checks it. Null when absent or not in the stored shape. */
export function readBriefEntry(rootDir: string, rel: string, opts: PathForOptions = {}): BriefEntry | null {
  if (!isBriefPath(rel)) return null;
  try {
    // Only from this machine's index for this root (the header's root check).
    if (!readBriefIndexHeader(rootDir, opts)) return null;
    const dir = briefIndexDir(rootDir, opts);
    const file = entryPath(rootDir, rel, opts);
    // An entry that is a symbolic link, or has one on its path, is not an entry (the hook refuses it too).
    if (linkOnPath(dir, `f/${rel}${ENTRY_SUFFIX}`)) return null;
    if (!fs.lstatSync(file).isFile()) return null;
    const [meta, json, third] = fs.readFileSync(file, 'utf8').split('\n');
    // The hook prints no line longer than this; neither does a start brief.
    if ((json ?? '').length > BRIEF_ENTRY_LINE_MAX) return null;
    if (!meta?.startsWith(`${ENTRY_FIRST_WORDS} kind=`) || !/^[a-z0-9=+ -]+$/.test(meta)) return null;
    if (!json?.startsWith(BRIEF_HOOK_PREFIX) || !json.endsWith(BRIEF_HOOK_SUFFIX)) return null;
    if (json.slice(BRIEF_HOOK_PREFIX.length, -BRIEF_HOOK_SUFFIX.length).includes('"')) return null;
    const kind = / kind=full( |$)/.test(meta) ? 'full' : / kind=none( |$)/.test(meta) ? 'none' : null;
    if (!kind) return null;
    const text = (JSON.parse(json) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    if (typeof text !== 'string') return null;
    return { kind, chars: text.length, meta, json, text, items: readItems(third) };
  } catch {
    return null;
  }
}

export type BriefIndexState = 'fresh' | 'stale' | 'absent';

/**
 * The index as a run row records it: `absent` with no header; `stale` when
 * `rel` (a root-relative file) changed after the build started; else `fresh`.
 */
export function briefIndexState(rootDir: string, rel?: string): BriefIndexState {
  const header = readBriefIndexHeader(rootDir);
  if (!header) return 'absent';
  if (!rel) return 'fresh';
  try {
    return fs.statSync(path.join(path.resolve(rootDir), rel)).mtimeMs > header.builtMs ? 'stale' : 'fresh';
  } catch {
    return 'fresh';
  }
}

/** `#component` to the files of its that have a `full` entry (at most 3 each). */
export function readBriefSymbols(rootDir: string, opts: PathForOptions = {}): Map<string, string[]> {
  const out = new Map<string, string[]>();
  try {
    if (!readBriefIndexHeader(rootDir, opts)) return out;
    const file = path.join(briefIndexDir(rootDir, opts), 'symbols.tsv');
    if (!fs.lstatSync(file).isFile()) return out;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const tab = line.indexOf('\t');
      if (tab <= 0) continue;
      const sym = line.slice(0, tab);
      const file = line.slice(tab + 1);
      if (!isBriefPath(file)) continue;
      out.set(sym, [...(out.get(sym) ?? []), file]);
    }
  } catch {
    // no index
  }
  return out;
}
