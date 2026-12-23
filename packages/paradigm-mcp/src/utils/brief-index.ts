/**
 * #brief-index: the compiled brief index, `.paradigm/.brief/` (generated,
 * gitignored by its own `.gitignore`).
 *
 * The Read hook fires on every Read, so it starts no process to find a
 * file's brief. `paradigm reindex` (and the MCP reindex) render every source
 * file's brief once and store the finished hook line here; the hook looks one
 * up by path.
 *
 * Layout:
 *   index             the header, written LAST. Line 1 `paradigm-brief-index 1`,
 *                     line 2 `root <physical root, forward slashes>`, then
 *                     `built`, `entries`, `from`, `description` lines. Its
 *                     mtime is set to the moment the build STARTED, so a
 *                     shell `[ file -nt index ]` means "changed since the scan".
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
 *   .gitignore        `*`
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
 */

import * as fs from 'fs';
import * as path from 'path';
import { loadImportEdges } from './import-edges-store.js';
import { listProjectFiles } from './project-files.js';
import { isTestPath } from './test-path.js';
import { buildBrief, briefMetaLine, type BriefItemData, type LedgerPushMeta } from './brief.js';
import type { LedgerSliceContext } from './ledger-slice.js';
import { log } from './mcp-logger.js';

export const BRIEF_INDEX_DIR = '.paradigm/.brief';
export const BRIEF_INDEX_VERSION = 1;
export const BRIEF_INDEX_FIRST_LINE = `paradigm-brief-index ${BRIEF_INDEX_VERSION}`;
/** Entries beyond this are left out, files with traps or checks kept first. */
export const BRIEF_INDEX_MAX_ENTRIES = 20_000;
const ENTRY_SUFFIX = '.b';
const ENTRY_FIRST_WORDS = `brief-entry ${BRIEF_INDEX_VERSION}`;
export const BRIEF_HOOK_PREFIX = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"';
export const BRIEF_HOOK_SUFFIX = '"}}';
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

export function briefIndexDir(rootDir: string): string {
  return path.join(path.resolve(rootDir), ...BRIEF_INDEX_DIR.split('/'));
}

function entryPath(rootDir: string, rel: string): string {
  return path.join(briefIndexDir(rootDir), 'f', ...`${rel}${ENTRY_SUFFIX}`.split('/'));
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
}

export interface CompileBriefIndexOptions {
  /** The project file list, when the caller already has it. */
  files?: readonly string[];
  /** Add each owning component's description line. Default: PARADIGM_BRIEF_DESCRIPTION=on. */
  includeDescription?: boolean;
  maxEntries?: number;
  now?: Date;
}

function writeAtomic(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

function listEntryFiles(dir: string, prefix = ''): string[] {
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const d of names) {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...listEntryFiles(path.join(dir, d.name), rel));
    else out.push(rel);
  }
  return out;
}

function pruneEmptyDirs(dir: string, stopAt: string): void {
  for (let d = dir; d.startsWith(stopAt) && d !== stopAt; d = path.dirname(d)) {
    try {
      fs.rmdirSync(d);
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
  const dir = briefIndexDir(root);
  const description = opts.includeDescription ?? process.env.PARADIGM_BRIEF_DESCRIPTION === 'on';
  const maxEntries = Math.max(1, Math.trunc(opts.maxEntries ?? BRIEF_INDEX_MAX_ENTRIES));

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
    pending.push({ rel, kind, rank, content: `${entryMetaLine(kind, meta)}\n${briefHookLine(brief.text)}\n${items}`, owners });
  }
  let truncated = 0;
  let kept = pending;
  if (pending.length > maxEntries) {
    kept = [...pending].sort((a, b) => a.rank - b.rank || (a.rel < b.rel ? -1 : 1)).slice(0, maxEntries);
    truncated = pending.length - kept.length;
  }

  fs.mkdirSync(path.join(dir, 'f'), { recursive: true });
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), '*\n', { encoding: 'utf8', flag: 'wx' });
  } catch {
    // already there
  }
  const fDir = path.join(dir, 'f');
  const stale = new Set(listEntryFiles(fDir));
  let written = 0;
  const symbols = new Map<string, string[]>();
  let full = 0;
  for (const p of kept) {
    const name = `${p.rel}${ENTRY_SUFFIX}`;
    stale.delete(name);
    const file = entryPath(root, p.rel);
    let same = false;
    try {
      same = fs.readFileSync(file, 'utf8') === p.content;
    } catch {
      // absent
    }
    if (!same) {
      try {
        writeAtomic(file, p.content);
        written++;
      } catch (e) {
        // A path that is now a folder, a name too long for the file system: no entry, the hook stays silent for it.
        log.component('#brief-index').warn('A brief entry could not be written', { file: p.rel, error: (e as Error)?.message ?? String(e) });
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
    try {
      fs.rmSync(file, { force: true });
      removed++;
      pruneEmptyDirs(path.dirname(file), fDir);
    } catch {
      // left for the next build
    }
  }

  const symbolLines = [...symbols.entries()].flatMap(([sym, list]) => list.map((f) => `${sym}\t${f}`));
  writeAtomic(path.join(dir, 'symbols.tsv'), symbolLines.length > 0 ? `${symbolLines.join('\n')}\n` : '');

  let physical = root;
  try {
    physical = fs.realpathSync(root);
  } catch {
    // keep the resolved form
  }
  const edges = loadImportEdges(root, { build: false });
  const header = [
    BRIEF_INDEX_FIRST_LINE,
    `root ${physical.split(path.sep).join('/')}`,
    `built ${started.toISOString()}`,
    `entries ${kept.length} full ${full} none ${kept.length - full}`,
    `from files=${files.length} purpose=${ctx.aggregation.purposeFiles.length} import-edges=${edges ? edges.generatedAt : 'absent'}`,
    `description ${description ? 'on' : 'off'}`,
    ...(truncated > 0 ? [`truncated ${truncated}`] : []),
  ];
  const headerFile = path.join(dir, 'index');
  writeAtomic(headerFile, `${header.join('\n')}\n`);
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

/** The header, or null when there is no usable index. */
export function readBriefIndexHeader(rootDir: string): BriefIndexHeader | null {
  const file = path.join(briefIndexDir(rootDir), 'index');
  try {
    const st = fs.statSync(file);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    if (lines[0] !== BRIEF_INDEX_FIRST_LINE || !lines[1]?.startsWith('root ')) return null;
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
export function readBriefEntry(rootDir: string, rel: string): BriefEntry | null {
  if (!isBriefPath(rel)) return null;
  try {
    const [meta, json, third] = fs.readFileSync(entryPath(rootDir, rel), 'utf8').split('\n');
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
export function readBriefSymbols(rootDir: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  try {
    for (const line of fs.readFileSync(path.join(briefIndexDir(rootDir), 'symbols.tsv'), 'utf8').split('\n')) {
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
