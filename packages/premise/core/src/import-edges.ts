/**
 * #import-edges: edges derived from TS/JS import statements.
 *
 * The ledger's recorded edges exist only where someone wrote another symbol's
 * name in a .purpose. This module derives the rest from code: which file
 * imports which, and through file ownership, which component depends on which.
 *
 *   - extractSpecifiers reads import / export-from / import() / require()
 *     specifiers with regular expressions. There is no TypeScript compiler
 *     here, so text that looks like an import inside a template string is read
 *     as one. Comments are skipped when they are whole lines or a block that
 *     opens at the start of a line; a block comment that opens after code on
 *     the same line is still read.
 *   - scanImportEdges resolves them against the project's file list (never the
 *     file system) and keeps the result in the ImportEdgeFile shape. A warm run
 *     stats each file and re-reads only the ones whose size or mtime changed.
 *   - buildFileOwnership maps a file to the component that names it, or to the
 *     nearest .purpose directory as `scope:<dir>`.
 *   - buildImportGraph turns both into importers and component-level edges, in
 *     memory, because ownership changes whenever a .purpose changes.
 *
 * Derived edges live only here. They are never written to a .purpose and never
 * added to SymbolEntry.references / referencedBy, so the live index and every
 * consumer of it see no change.
 *
 * Bound: a specifier is resolved by path arithmetic on root-relative paths and
 * looked up in the caller's file list. A path that leaves the root is dropped,
 * a symbolic link is never read, and nothing outside the root is opened.
 *
 * Cost: every pattern and scan here is linear in the file (the `import … from`
 * span is capped at IMPORT_STATEMENT_MAX_CHARS), a config file over
 * CONFIG_JSON_MAX_BYTES is not read, and a persisted scan is shape-checked
 * before use, so a hostile file can slow a scan but not stall it.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { GENERATED_FILE_MAX_BYTES, PURPOSE_PATH_KEYS, projectOf, readProjectText } from '@a-company/purpose-core';
import type { SymbolEntry } from './types.js';

/** Extensions scanned in this version: TypeScript and JavaScript only. */
export const IMPORT_EDGE_EXTENSIONS: readonly string[] = Object.freeze([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs',
]);

/** Where the scan is kept, relative to the project root. Generated, gitignored. */
export const IMPORT_EDGES_FILE = '.paradigm/import-edges.json';

/** A file larger than this is not read (bundles, generated tables). */
export const IMPORT_EDGE_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** A `package.json` / `tsconfig*.json` larger than this is not read. */
export const CONFIG_JSON_MAX_BYTES = 256 * 1024;

/** Unresolved specifiers kept per file, and the length each is cut to. */
export const UNRESOLVED_MAX_ENTRIES = 50;
export const UNRESOLVED_MAX_CHARS = 200;

export interface ImportEdgeFileEntry {
  /** Root-relative files this file imports. Sorted, no duplicates. */
  imports: string[];
  mtimeMs: number;
  size: number;
  /** Specifiers that should name a project file and did not resolve (relative paths, path aliases). */
  unresolved?: string[];
  /** How many specifiers name something outside the project (packages, node built-ins, paths above the root). */
  external?: number;
}

export interface ImportEdgeFile {
  version: 1;
  generatedAt: string;
  languages: ['ts', 'js'];
  stats: { files: number; imports: number; resolved: number; unresolved: number; external: number; ms: number };
  /** Workspace package name to its root-relative directory ('' is the root). A change forces a full re-read. */
  packages?: Record<string, string>;
  /** Root-relative, forward slashes. */
  files: Record<string, ImportEdgeFileEntry>;
}

// ── Specifier extraction ─────────────────────────────────────────────────────

// `import … from 'x'` and `export … from 'x'`, across lines. Between the keyword
// and `from` only names, braces, commas and `*` may appear, so the match cannot
// run through a quote, a `;`, a `(` or a `=` into an unrelated statement. The
// span is bounded: an unbounded one is quadratic on a file of `import a` lines
// that never reach a `from`.
const FROM_RE = /^[ \t]*(?:import|export)\b[^'"`;()=]{0,2000}?\bfrom\s*(['"])([^'"\n]+)\1/gm;
// `import 'x'`
const SIDE_EFFECT_RE = /^[ \t]*import\s*(['"])([^'"\n]+)\1/gm;
// `import('x')` and `require('x')` with a string literal
const CALL_RE = /\b(?:import|require)\s*\(\s*(['"])([^'"\n]+)\1\s*[),]/g;
// A line that is only a comment
const COMMENT_LINE_RE = /^[ \t]*(?:\/\/|\/\*|\*).*$/gm;
// A block comment that opens at the start of a line
const BLOCK_OPEN_RE = /^[ \t]*\/\*/gm;

/**
 * Remove block comments that open at the start of a line, in one pass. One
 * that opens after code is left alone: telling it from `/*` inside a string
 * (a glob such as 'src/**' + '/*.ts') needs a tokenizer. An unterminated
 * comment is left as it is.
 */
function stripLeadingBlockComments(content: string): string {
  if (!content.includes('/*')) return content;
  let out = '';
  let from = 0;
  BLOCK_OPEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BLOCK_OPEN_RE.exec(content)) !== null) {
    const end = content.indexOf('*/', m.index + m[0].length);
    if (end === -1) break;
    out += content.slice(from, m.index);
    from = end + 2;
    BLOCK_OPEN_RE.lastIndex = from;
  }
  return from === 0 ? content : out + content.slice(from);
}

/**
 * The module specifiers a TS/JS source names, in first-seen order without
 * duplicates. Whole-line comments and block comments that open a line are
 * skipped; nothing else is parsed.
 */
export function extractSpecifiers(content: string): string[] {
  const text = stripLeadingBlockComments(content).replace(COMMENT_LINE_RE, '');
  const seen = new Set<string>();
  for (const re of [FROM_RE, SIDE_EFFECT_RE, CALL_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) seen.add(m[2]);
  }
  return [...seen];
}

// ── Resolution ───────────────────────────────────────────────────────────────

function isCodeFile(rel: string): boolean {
  const dot = rel.lastIndexOf('.');
  return dot > rel.lastIndexOf('/') && IMPORT_EDGE_EXTENSIONS.includes(rel.slice(dot));
}

/** The source extensions a compiled-output extension stands for (`./x.js` is written for `x.ts`). */
const SOURCE_FOR: Record<string, readonly string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

const GUESS_EXTENSIONS: readonly string[] = [...IMPORT_EDGE_EXTENSIONS, '.d.ts'];

export interface ImportResolver {
  /** Classify one specifier written in `fromFile` (root-relative). */
  resolve(fromFile: string, specifier: string): ResolvedSpecifier;
  /** Workspace package name to root-relative directory. */
  packages: Record<string, string>;
}

export type ResolvedSpecifier =
  | { kind: 'resolved'; path: string }
  /** A relative path or a path alias that names no listed file. */
  | { kind: 'unresolved' }
  /** A package, a node built-in, or a path that leaves the project root. */
  | { kind: 'external' }
  /** A listed file that is not TS/JS (JSON, CSS, an image). Not an edge and not a miss. */
  | { kind: 'asset' };

/** Join root-relative posix parts; null when the result leaves the root. */
function joinInsideRoot(dir: string, rel: string): string | null {
  const joined = path.posix.normalize(dir ? `${dir}/${rel}` : rel);
  if (joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) return null;
  return joined === '.' ? '' : joined.replace(/\/+$/, '');
}

/**
 * JSON with comments and trailing commas (tsconfig) to plain JSON. One pass
 * that knows strings, so `"@app/*"` is not read as a comment opener and an
 * unterminated `/*` costs nothing extra (the rest of the text is dropped).
 */
export function stripJsonComments(text: string): string {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"' && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, Math.min(j + 1, n));
      i = j + 1;
    } else if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i);
      i = nl === -1 ? n : nl;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
    } else {
      // Copy the run up to the next character that can open a string or a comment.
      let j = i + 1;
      while (j < n && text[j] !== '"' && text[j] !== '/') j++;
      out += text.slice(i, j);
      i = j;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function readJson(root: string, rel: string): Record<string, unknown> | null {
  const abs = path.join(root, rel);
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink() || !st.isFile() || st.size > CONFIG_JSON_MAX_BYTES) return null;
    const parsed: unknown = JSON.parse(stripJsonComments(readProjectText(abs, root, { maxBytes: CONFIG_JSON_MAX_BYTES })));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** One workspace glob (`packages/*`, `apps/**`) as a test on a root-relative directory. */
function workspaceGlob(pattern: string): RegExp | null {
  const p = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!p || p.length > 300 || p.startsWith('/') || p.split('/').includes('..')) return null;
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '*' && p[i + 1] === '*') {
      // `**/` spans any number of directories, none included
      if (p[i + 2] === '/') {
        re += '(?:[^/]+/)*';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/**
 * The directories that are workspace packages, as a test: the root, plus what
 * the root `package.json` `workspaces` (an array, or `{ packages }`) or a
 * `pnpm-workspace.yaml` names. A `!pattern` takes directories out. Any other
 * `package.json` in the tree (a fixture, a template, a vendored copy) is not a
 * package the project can import by name.
 */
function workspaceDirTest(rootDir: string, files: ReadonlySet<string>): (dir: string) => boolean {
  const patterns: string[] = [];
  const take = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') patterns.push(x);
  };
  if (files.has('package.json')) {
    const ws = readJson(rootDir, 'package.json')?.workspaces;
    take(ws);
    if (ws && typeof ws === 'object' && !Array.isArray(ws)) take((ws as Record<string, unknown>).packages);
  }
  if (files.has('pnpm-workspace.yaml')) {
    try {
      const abs = path.join(rootDir, 'pnpm-workspace.yaml');
      const st = fs.lstatSync(abs);
      if (st.isFile() && st.size <= CONFIG_JSON_MAX_BYTES) {
        const doc = yaml.load(readProjectText(abs, rootDir, { maxBytes: CONFIG_JSON_MAX_BYTES }));
        if (doc && typeof doc === 'object') take((doc as Record<string, unknown>).packages);
      }
    } catch {
      // unreadable: the package.json list stands
    }
  }
  const include: RegExp[] = [];
  const exclude: RegExp[] = [];
  for (const raw of patterns.slice(0, 200)) {
    const negated = raw.startsWith('!');
    const re = workspaceGlob(negated ? raw.slice(1) : raw);
    if (re) (negated ? exclude : include).push(re);
  }
  return (dir) => dir === '' || (include.some((re) => re.test(dir)) && !exclude.some((re) => re.test(dir)));
}

/**
 * Build the resolver for one file list. Reads the `package.json` of each
 * workspace package (the root, and the directories its `workspaces` globs
 * match) for names, and every listed `tsconfig*.json` / `jsconfig.json` for
 * path-alias prefixes; everything else is a lookup in `files`.
 */
export function createImportResolver(rootDir: string, files: readonly string[]): ImportResolver {
  const all = new Set(files);
  const code = new Set(files.filter(isCodeFile));

  const packages: Record<string, string> = {};
  const aliasExact = new Set<string>();
  const aliasPrefixes: string[] = [];
  const isWorkspaceDir = workspaceDirTest(rootDir, all);
  for (const rel of files) {
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    if (base === 'package.json') {
      const dir = rel === base ? '' : rel.slice(0, -base.length - 1);
      if (!isWorkspaceDir(dir)) continue;
      const name = readJson(rootDir, rel)?.name;
      // The shallowest package wins a duplicated name.
      if (typeof name === 'string' && name && (packages[name] === undefined || dir.length < packages[name].length)) {
        packages[name] = dir;
      }
    } else if (/^(?:tsconfig(?:\.[\w-]+)?|jsconfig)\.json$/.test(base)) {
      const options = readJson(rootDir, rel)?.compilerOptions;
      const paths = options && typeof options === 'object' ? (options as Record<string, unknown>).paths : undefined;
      if (paths && typeof paths === 'object') {
        for (const key of Object.keys(paths)) {
          if (key.endsWith('*')) aliasPrefixes.push(key.slice(0, -1));
          else aliasExact.add(key);
        }
      }
    }
  }
  const packageNames = Object.keys(packages).sort((a, b) => b.length - a.length);

  const resolvePath = (target: string, indexOnly: boolean): string | null => {
    if (!indexOnly) {
      if (code.has(target)) return target;
      const dot = target.lastIndexOf('.');
      if (dot > target.lastIndexOf('/')) {
        const stem = target.slice(0, dot);
        for (const ext of SOURCE_FOR[target.slice(dot)] ?? []) {
          if (code.has(stem + ext)) return stem + ext;
        }
      }
      for (const ext of GUESS_EXTENSIONS) {
        if (code.has(target + ext)) return target + ext;
      }
    }
    const prefix = target ? `${target}/` : '';
    for (const ext of IMPORT_EDGE_EXTENSIONS) {
      if (code.has(`${prefix}index${ext}`)) return `${prefix}index${ext}`;
    }
    return null;
  };

  const resolvePackage = (name: string, sub: string): string => {
    const dir = packages[name];
    const at = (p: string): string => (dir ? `${dir}/${p}` : p);
    if (sub) {
      const hit = resolvePath(at(sub), false) ?? resolvePath(at(`src/${sub}`), false);
      if (hit) return hit;
    }
    // The package's entry source when one is listed; its package.json (the
    // package root) otherwise, so the edge still lands in the package.
    return resolvePath(at('src'), true) ?? resolvePath(dir, true) ?? at('package.json');
  };

  const resolve = (fromFile: string, specifier: string): ResolvedSpecifier => {
    const spec = specifier.split('?')[0];
    if (spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../')) {
      const slash = fromFile.lastIndexOf('/');
      const target = joinInsideRoot(slash === -1 ? '' : fromFile.slice(0, slash), spec);
      if (target === null) return { kind: 'external' };
      const hit = resolvePath(target, spec === '.' || spec === '..' || spec.endsWith('/'));
      if (hit) return { kind: 'resolved', path: hit };
      return all.has(target) ? { kind: 'asset' } : { kind: 'unresolved' };
    }
    for (const name of packageNames) {
      if (spec === name) return { kind: 'resolved', path: resolvePackage(name, '') };
      if (spec.startsWith(`${name}/`)) return { kind: 'resolved', path: resolvePackage(name, spec.slice(name.length + 1)) };
    }
    if (
      aliasExact.has(spec) ||
      aliasPrefixes.some((p) => spec.startsWith(p)) ||
      spec.startsWith('@/') ||
      spec.startsWith('~/') ||
      spec.startsWith('#')
    ) {
      return { kind: 'unresolved' };
    }
    return { kind: 'external' };
  };

  return { resolve, packages };
}

// ── Scan and cache ───────────────────────────────────────────────────────────

export interface ImportEdgeScan {
  data: ImportEdgeFile;
  /** Files read in this run. Equal to stats.files on a cold run, 0 on a warm run with nothing changed. */
  reread: number;
}

function samePackages(a: Record<string, string> | undefined, b: Record<string, string>): boolean {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
}

/**
 * Scan the TS/JS files in `files` (root-relative, forward slashes: the whole
 * project list, so non-code imports can be told from misses).
 *
 * With `previous`, a file whose size and mtime are unchanged is not read again:
 * its resolved imports are kept while their targets are still listed, and its
 * unresolved specifiers are tried again against the new list. A file whose
 * target went away is re-read.
 */
export function scanImportEdges(
  rootDir: string,
  files: readonly string[],
  previous?: ImportEdgeFile | null,
): ImportEdgeScan {
  const started = Date.now();
  const root = path.resolve(rootDir);
  const resolver = createImportResolver(root, files);
  const listed = new Set(files);
  const prior = previous && previous.version === 1 && samePackages(previous.packages, resolver.packages) ? previous.files : {};

  const out: Record<string, ImportEdgeFileEntry> = {};
  const stats = { files: 0, imports: 0, resolved: 0, unresolved: 0, external: 0, ms: 0 };
  let reread = 0;

  const classify = (rel: string, specifiers: readonly string[], entry: ImportEdgeFileEntry): void => {
    const imports = new Set(entry.imports);
    const unresolved: string[] = [];
    for (const spec of specifiers) {
      const r = resolver.resolve(rel, spec);
      if (r.kind === 'resolved') {
        if (r.path !== rel) imports.add(r.path);
      } else if (r.kind === 'unresolved') {
        if (unresolved.length < UNRESOLVED_MAX_ENTRIES) unresolved.push(spec.slice(0, UNRESOLVED_MAX_CHARS));
      } else if (r.kind === 'external') entry.external = (entry.external ?? 0) + 1;
    }
    entry.imports = [...imports].sort();
    if (unresolved.length > 0) entry.unresolved = unresolved;
    else delete entry.unresolved;
  };

  for (const rel of files) {
    if (!isCodeFile(rel)) continue;
    let st: fs.Stats;
    try {
      st = fs.lstatSync(path.join(root, rel));
    } catch {
      continue;
    }
    // A link may point outside the root; it is never followed.
    if (!st.isFile()) continue;

    const before = prior[rel];
    let entry: ImportEdgeFileEntry;
    if (before && before.size === st.size && before.mtimeMs === st.mtimeMs && before.imports.every((t) => listed.has(t))) {
      entry = { imports: before.imports, mtimeMs: before.mtimeMs, size: before.size };
      if (before.external) entry.external = before.external;
      if (before.unresolved?.length) classify(rel, before.unresolved, entry);
    } else {
      entry = { imports: [], mtimeMs: st.mtimeMs, size: st.size };
      if (st.size <= IMPORT_EDGE_MAX_FILE_BYTES) {
        let content = '';
        try {
          content = readProjectText(path.join(root, rel), root, { maxBytes: IMPORT_EDGE_MAX_FILE_BYTES });
        } catch {
          // unreadable: recorded with no imports
        }
        reread++;
        classify(rel, extractSpecifiers(content), entry);
      }
    }
    out[rel] = entry;
    stats.files++;
    stats.resolved += entry.imports.length;
    stats.unresolved += entry.unresolved?.length ?? 0;
    stats.external += entry.external ?? 0;
  }
  stats.imports = stats.resolved + stats.unresolved + stats.external;
  stats.ms = Date.now() - started;

  return {
    data: {
      version: 1,
      generatedAt: new Date().toISOString(),
      languages: ['ts', 'js'],
      stats,
      packages: resolver.packages,
      files: out,
    },
    reread,
  };
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/**
 * True when `parsed` has the ImportEdgeFile shape the readers rely on: every
 * entry's `imports` is a string array, sizes and counts are numbers. The file
 * is generated and gitignored, but a checked-in or hand-edited copy must not
 * throw in buildImportGraph or put arbitrary values in an answer.
 */
export function isImportEdgeFile(parsed: unknown): parsed is ImportEdgeFile {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const p = parsed as Record<string, unknown>;
  if (p.version !== 1) return false;
  const stats = p.stats as Record<string, unknown> | null | undefined;
  if (!stats || typeof stats !== 'object') return false;
  for (const key of ['files', 'imports', 'resolved', 'unresolved', 'external']) {
    if (typeof stats[key] !== 'number' || !Number.isFinite(stats[key])) return false;
  }
  if (p.packages !== undefined) {
    if (!p.packages || typeof p.packages !== 'object' || Array.isArray(p.packages)) return false;
    if (!Object.values(p.packages).every((v) => typeof v === 'string')) return false;
  }
  if (!p.files || typeof p.files !== 'object' || Array.isArray(p.files)) return false;
  for (const entry of Object.values(p.files as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') return false;
    const e = entry as Record<string, unknown>;
    if (!isStringArray(e.imports)) return false;
    if (typeof e.mtimeMs !== 'number' || typeof e.size !== 'number') return false;
    if (e.unresolved !== undefined && !isStringArray(e.unresolved)) return false;
    if (e.external !== undefined && typeof e.external !== 'number') return false;
  }
  return true;
}

/** Read a persisted scan. Null when it is absent, unreadable, another version or not the expected shape. */
export function readImportEdgeFile(rootDir: string, file: string = path.join(rootDir, IMPORT_EDGES_FILE)): ImportEdgeFile | null {
  try {
    const parsed: unknown = JSON.parse(readProjectText(file, projectOf(file, rootDir), { maxBytes: GENERATED_FILE_MAX_BYTES }));
    return isImportEdgeFile(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Write a scan (temp file then rename, so a reader never sees half a file). */
export function writeImportEdgeFile(rootDir: string, data: ImportEdgeFile, file: string = path.join(rootDir, IMPORT_EDGES_FILE)): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Scan and persist: reads the previous scan from `file` (default
 * `.paradigm/import-edges.json`), re-reads only changed files, writes the
 * result back.
 */
export function refreshImportEdges(rootDir: string, files: readonly string[], file?: string): ImportEdgeScan {
  const scan = scanImportEdges(rootDir, files, readImportEdgeFile(rootDir, file));
  writeImportEdgeFile(rootDir, scan.data, file);
  return scan;
}

// ── Ownership ────────────────────────────────────────────────────────────────

/**
 * The .purpose keys that say which files a component is: the shared path-key
 * list without the test keys and without `source`, which is not a path on
 * every project.
 */
export const OWNER_PATH_KEYS: readonly string[] = Object.freeze(
  PURPOSE_PATH_KEYS.filter((k) => k !== 'tests' && k !== 'test' && k !== 'source'),
);

/** Strip `./`, a `:line` or `#heading` anchor, a trailing glob and trailing slashes. */
export function normalizeDeclaredPath(raw: string): string {
  let p = raw.trim().replace(/\\/g, '/');
  p = p.replace(/:\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/, '');
  const hash = p.indexOf('#');
  if (hash > 0) p = p.slice(0, hash);
  p = p.replace(/^\.\//, '');
  const segs = p.split('/');
  const globAt = segs.findIndex((s) => /[*?[{]/.test(s));
  if (globAt >= 0) p = segs.slice(0, globAt).join('/');
  return p.replace(/\/+$/, '');
}

/**
 * Where a path declared in a .purpose may point, root-relative, in the order
 * tried: the .purpose directory, each ancestor directory up to the root, then
 * the root. Candidates that leave the root are left out.
 */
export function declaredPathCandidates(purposeDir: string, declared: string): string[] {
  const p = normalizeDeclaredPath(declared);
  if (!p || path.posix.isAbsolute(p)) return [];
  const out: string[] = [];
  let dir = purposeDir === '.' ? '' : purposeDir;
  for (;;) {
    const c = joinInsideRoot(dir, p);
    if (c && !out.includes(c)) out.push(c);
    if (!dir) break;
    const slash = dir.lastIndexOf('/');
    dir = slash === -1 ? '' : dir.slice(0, slash);
  }
  return out;
}

/** Path strings an item declares under `keys`. */
export function declaredPathsOf(item: unknown, keys: readonly string[] = OWNER_PATH_KEYS): string[] {
  const out: string[] = [];
  if (!item || typeof item !== 'object' || Array.isArray(item)) return out;
  for (const key of keys) {
    const v = (item as Record<string, unknown>)[key];
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') out.push(x);
  }
  return out;
}

export interface FileOwnership {
  /** Components that name the file, or the deepest directory that contains it. Sorted; empty when none does. */
  ownersOf(file: string): string[];
  /** `scope:<dir>` for the nearest ancestor .purpose (`scope:.` at the root); null when there is none. */
  scopeOf(file: string): string | null;
  /** ownersOf, or the scope when no component names the file. */
  ownerLabels(file: string): string[];
  /** The listed files a component owns, after the longest-match rule. Sorted. */
  filesOf(symbol: string): string[];
  /** The paths a component declares that resolved (root-relative; a directory ends with `/`). */
  declaredOf(symbol: string): string[];
  /** Listed files under a `scope:<dir>` that no component names. */
  filesOfScope(scope: string): string[];
  /** Components that own at least one listed file. */
  owningSymbols: string[];
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/**
 * `dir` relative to `root` (posix, '' for the root itself), or null when it is
 * outside. The caller's root and the aggregation's paths can name the same
 * directory two ways (a symlinked root, `/tmp` and `/private/tmp`), so a path
 * that reads as outside is compared again by real path before it is dropped.
 */
function makeInsideRoot(root: string): (dir: string) => string | null {
  let realRoot: string | null | undefined;
  const inside = (base: string, dir: string): string | null => {
    const rel = path.relative(base, dir);
    return rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel) ? null : toPosix(rel);
  };
  return (dir) => {
    const direct = inside(root, dir);
    if (direct !== null) return direct;
    try {
      if (realRoot === undefined) realRoot = fs.realpathSync(root);
      return realRoot === null ? null : inside(realRoot, fs.realpathSync(dir));
    } catch {
      if (realRoot === undefined) realRoot = null;
      return null;
    }
  };
}

/**
 * Map files to owners. `symbols` is the aggregation's symbol list and
 * `purposeFiles` its .purpose paths (absolute); `files` is the project file
 * list. Only declared components own files. A file no component names belongs
 * to its folder's scope and is never attributed to the components declared
 * there, which would invent edges.
 */
export function buildFileOwnership(
  rootDir: string,
  symbols: readonly SymbolEntry[],
  purposeFiles: readonly string[],
  files: readonly string[],
): FileOwnership {
  const root = path.resolve(rootDir);
  const insideRoot = makeInsideRoot(root);
  const fileSet = new Set(files);
  const dirSet = new Set<string>();
  for (const f of files) {
    let slash = f.lastIndexOf('/');
    while (slash !== -1) {
      const dir = f.slice(0, slash);
      if (dirSet.has(dir)) break;
      dirSet.add(dir);
      slash = dir.lastIndexOf('/');
    }
  }

  const byFile = new Map<string, Set<string>>();
  const byDir = new Map<string, Set<string>>();
  const declared = new Map<string, string[]>();
  const add = (map: Map<string, Set<string>>, key: string, symbol: string): void => {
    const set = map.get(key);
    if (set) set.add(symbol);
    else map.set(key, new Set([symbol]));
  };

  for (const entry of symbols) {
    if (entry.type !== 'component' || entry.source !== 'purpose' || entry.declared === false) continue;
    // The canonical entry carries the item that won (last declaration wins).
    const rel = insideRoot(path.dirname(entry.filePath));
    if (rel === null) continue;
    for (const raw of declaredPathsOf(entry.data)) {
      for (const candidate of declaredPathCandidates(rel, raw)) {
        const isFile = fileSet.has(candidate);
        if (!isFile && !dirSet.has(candidate)) continue;
        add(isFile ? byFile : byDir, candidate, entry.symbol);
        const list = declared.get(entry.symbol) ?? [];
        const shown = isFile ? candidate : `${candidate}/`;
        if (!list.includes(shown)) list.push(shown);
        declared.set(entry.symbol, list);
        break;
      }
    }
  }

  const purposeDirs = new Set<string>();
  for (const p of purposeFiles) {
    const rel = insideRoot(path.dirname(p));
    if (rel !== null) purposeDirs.add(rel);
  }

  const ownerCache = new Map<string, string[]>();
  const ownersOf = (file: string): string[] => {
    const cached = ownerCache.get(file);
    if (cached) return cached;
    let found = byFile.get(file);
    let slash = file.lastIndexOf('/');
    while (!found && slash !== -1) {
      const dir = file.slice(0, slash);
      found = byDir.get(dir);
      slash = dir.lastIndexOf('/');
    }
    const owners = found ? [...found].sort() : [];
    ownerCache.set(file, owners);
    return owners;
  };

  const scopeOf = (file: string): string | null => {
    let slash = file.lastIndexOf('/');
    while (slash !== -1) {
      const dir = file.slice(0, slash);
      if (purposeDirs.has(dir)) return `scope:${dir}`;
      slash = dir.lastIndexOf('/');
    }
    return purposeDirs.has('') ? 'scope:.' : null;
  };

  const owned = new Map<string, string[]>();
  const scoped = new Map<string, string[]>();
  for (const f of files) {
    const owners = ownersOf(f);
    if (owners.length > 0) {
      for (const o of owners) {
        const list = owned.get(o);
        if (list) list.push(f);
        else owned.set(o, [f]);
      }
      continue;
    }
    const scope = scopeOf(f);
    if (!scope) continue;
    const list = scoped.get(scope);
    if (list) list.push(f);
    else scoped.set(scope, [f]);
  }

  return {
    ownersOf,
    scopeOf,
    ownerLabels: (file) => {
      const owners = ownersOf(file);
      if (owners.length > 0) return owners;
      const scope = scopeOf(file);
      return scope ? [scope] : [];
    },
    filesOf: (symbol) => owned.get(symbol) ?? [],
    declaredOf: (symbol) => declared.get(symbol) ?? [],
    filesOfScope: (scope) => scoped.get(scope) ?? [],
    owningSymbols: [...owned.keys()].sort(),
  };
}

// ── Graph ────────────────────────────────────────────────────────────────────

export interface ImportGraph {
  /** Files that import `file`. Sorted. */
  importersOf(file: string): string[];
  /** Files `file` imports. */
  importsOf(file: string): string[];
  /** True when the scan read this file. */
  scanned(file: string): boolean;
  /** Owners (components or scopes) whose files import a file of `owner`. Sorted, never `owner` itself. */
  dependentsOf(owner: string): string[];
  /** Owners whose files are imported by a file of `owner`. Sorted, never `owner` itself. */
  dependenciesOf(owner: string): string[];
}

/**
 * Whether an import from a file owned by `fromOwners` to a file owned by
 * `toOwners` is an edge from owner `a` to owner `b`. Not when they are the
 * same owner, and not when both own both files (two components declared on
 * one directory would otherwise each depend on the other through every import
 * inside it). The one rule for the graph, the slice and the doctor report.
 */
export function isOwnerEdge(a: string, b: string, fromOwners: readonly string[], toOwners: readonly string[]): boolean {
  if (a === b) return false;
  return !(fromOwners.includes(b) && toOwners.includes(a));
}

/**
 * Importers and owner-level edges, computed in memory. An edge A to B exists
 * when a file owned by A imports a file owned by B and isOwnerEdge holds.
 */
export function buildImportGraph(data: ImportEdgeFile, ownership: FileOwnership): ImportGraph {
  const reverse = new Map<string, string[]>();
  for (const from of Object.keys(data.files)) {
    for (const to of data.files[from].imports) {
      const list = reverse.get(to);
      if (list) list.push(from);
      else reverse.set(to, [from]);
    }
  }
  for (const list of reverse.values()) list.sort();

  let down: Map<string, Set<string>> | null = null;
  let up: Map<string, Set<string>> | null = null;
  const edges = (): void => {
    down = new Map();
    up = new Map();
    const add = (map: Map<string, Set<string>>, key: string, value: string): void => {
      const set = map.get(key);
      if (set) set.add(value);
      else map.set(key, new Set([value]));
    };
    for (const from of Object.keys(data.files)) {
      const fromOwners = ownership.ownerLabels(from);
      if (fromOwners.length === 0) continue;
      for (const to of data.files[from].imports) {
        const toOwners = ownership.ownerLabels(to);
        for (const b of toOwners) {
          for (const a of fromOwners) {
            if (!isOwnerEdge(a, b, fromOwners, toOwners)) continue;
            add(down, b, a);
            add(up, a, b);
          }
        }
      }
    }
  };
  const sorted = (set: Set<string> | undefined): string[] => (set ? [...set].sort() : []);

  return {
    importersOf: (file) => reverse.get(file) ?? [],
    importsOf: (file) => data.files[file]?.imports ?? [],
    scanned: (file) => Object.prototype.hasOwnProperty.call(data.files, file),
    dependentsOf: (owner) => {
      if (!down) edges();
      return sorted(down!.get(owner));
    },
    dependenciesOf: (owner) => {
      if (!up) edges();
      return sorted(up!.get(owner));
    },
  };
}
