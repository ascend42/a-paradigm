/**
 * #ways-in: how a project can be entered, derived from what it already says.
 *
 * A way in is one string, `<kind>:<id>` (Paradigm 9.0, spec B3). Four kinds
 * are derived here; the others (`ui`, `file`, `job`) are only ever recorded by
 * hand in a .purpose `ways_in` list.
 *
 *   - `http:` the routes of each portal.yaml (`routes:`), with their gates;
 *   - `cli:`  the `bin` entries of each workspace package.json, and
 *             commander-style `.command('name')` calls in TS/JS files that
 *             mention commander, yargs or `new Command(`. A subcommand is
 *             recorded with its parent (`cli:situation confirm`) when the
 *             line, or the line above, shows the variable it is added to;
 *   - `mcp:`  tool registrations with a literal name in TS/JS: `.tool('name'`,
 *             `.registerTool('name'`, and an object whose `name: 'literal'`
 *             is followed within a few lines by `inputSchema`. A name that a
 *             `{ tool, op }` table in the project maps to a family operation
 *             is recorded in the family form (`mcp:paradigm_lore#record`),
 *             never under the per-operation name;
 *   - `hook:` the events of each `hooks.json` and of `.claude/settings.json`
 *             (`hooks: { <Event>: [{ matcher, hooks: [{ command }] }] }`),
 *             tied to the script the command names when that is a project file.
 *
 * Each entry names the file it enters and, when a line shows it, its
 * `handler`: the file a route's path is registered in, the file a command's
 * action is imported from, the file a hook script was copied from. Who owns
 * those files is #work-map's business. The extractors are line-level patterns,
 * as in #import-edges: there is no compiler, so a name built at run time is
 * not seen, a parent or a handler that no nearby line shows is not found, and
 * a pattern inside a string is read as code. `notScanned` says all of this in
 * words, so "none derived" is never read as "none".
 *
 * Bound: paths are root-relative and looked up in the caller's file list; a
 * symbolic link is never read; a source file over WAYS_IN_MAX_FILE_BYTES, a
 * config over CONFIG_JSON_MAX_BYTES and a line over WAYS_IN_LINE_MAX are
 * skipped; every pattern is bounded and runs on one line.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { parseWayIn, readProjectText, type WayInKind } from '@a-company/purpose-core';
import { CONFIG_JSON_MAX_BYTES, IMPORT_EDGE_EXTENSIONS, createImportResolver, stripJsonComments } from './import-edges.js';

export const WAYS_IN_MAX_FILE_BYTES = 2 * 1024 * 1024;
/** A line longer than this is not searched (minified or generated code). */
export const WAYS_IN_LINE_MAX = 500;
/** Ways in kept per file. */
export const WAYS_IN_PER_FILE_CAP = 2000;
/** A portal.yaml larger than this is not read. */
export const PORTAL_MAX_BYTES = 1024 * 1024;
/** Lines after a `name: 'literal'` line searched for `inputSchema`. */
const TOOL_SCHEMA_LOOKAHEAD = 12;

export interface DerivedWayIn {
  /** `<kind>:<id>`. */
  id: string;
  kind: WayInKind;
  /** Root-relative file the way in enters, or the config file that declares it. */
  file: string;
  /** 1-based, for ways in read from source lines. */
  line?: number;
  /** `http:` only: the gates the route names. */
  gates?: string[];
  /**
   * The file that answers this way in, when it is not `file` and a line shows
   * it: the source a route's path is registered in (`http:`), the file the
   * command's action is imported from (`cli:`), the project file a hook script
   * is a byte-for-byte copy of (`hook:`). Ownership follows it.
   */
  handler?: string;
}

/** A call to requireGate or checkGate with a gate name as a string literal: code that refuses access by a named gate. */
export interface GateCall {
  /** `^name`. */
  gate: string;
  file: string;
  line: number;
}

export interface WaysInScan {
  found: DerivedWayIn[];
  /** Gate checks written in TS/JS source, read in the same pass. At most GATE_CALL_CAP. */
  gateCalls: GateCall[];
  /** Count per derived kind; a kind with nothing found is 0, not absent. */
  byKind: Record<'http' | 'cli' | 'mcp' | 'hook', number>;
  /** TS/JS source files read. */
  scannedFiles: number;
  /** Files not read: over the size cap, a symbolic link, unreadable. */
  skipped: number;
  /** What this scan does not see, in plain words. Never empty. */
  notScanned: string[];
  ms: number;
}

const COMMAND_RE = /\.command\(\s*(['"`])([A-Za-z0-9][A-Za-z0-9:_-]{0,63})(?=[\s'"`<[])/g;
const COMMAND_OPEN_RE = /\.command\(\s*$/;
const COMMAND_NEXT_RE = /^\s*(['"`])([A-Za-z0-9][A-Za-z0-9:_-]{0,63})(?=[\s'"`<[])/;
const CLI_LIBRARY_RE = /\bcommander\b|\byargs\b|new Command\(/;
/** Lines after a `.command(` searched for the import of its action; the search stops at the next `.command(`. */
const CLI_ACTION_LOOKAHEAD = 40;
/** Lines above a `.command(` that opens a line, searched for what it is added to. */
const CLI_RECEIVER_LOOKBACK = 3;
const RECEIVER_RE = /(?:^|[\s;({,])(?:(?:const|let|var)\s+([A-Za-z_$][\w$]{0,63})\s*=\s*)?([A-Za-z_$][\w$]{0,63})\s*$/;
const RECEIVER_LINE_RE = /^\s*(?:export\s+)?(?:(?:const|let|var)\s+([A-Za-z_$][\w$]{0,63})\s*=\s*)?([A-Za-z_$][\w$]{0,63})\s*$/;
const DYNAMIC_IMPORT_RE = /\bimport\(\s*(['"`])([^'"`\s]{1,300})\1\s*\)/;
const ACTION_IDENT_RE = /\.action\(\s*([A-Za-z_$][\w$]{0,63})\s*[),]/;
const IMPORT_FROM_RE = /\bfrom\s*(['"])([^'"\s]{1,300})\1/;
/** Lines of one multi-line `import { ... } from` read for its names. */
const IMPORT_BLOCK_MAX = 80;
const ROUTE_CALL_RE = /\.(get|post|put|patch|delete|all)\(\s*(['"`])(\/[^'"`\s]{0,200})\2/g;
const MOUNT_RE = /\.use\(\s*(['"`])(\/[^'"`\s]{0,200})\1\s*,\s*(?:await\s+)?([A-Za-z_$][\w$]{0,63})/g;
const TOOL_ALIAS_RE = /^\s*(['"`]?)([A-Za-z0-9_.\-/]{1,64})\1\s*:\s*\{\s*tool:\s*(['"`])([A-Za-z0-9_.\-/]{1,64})\3(?:\s*,\s*op:\s*(['"`])([A-Za-z0-9_.\-/]{1,64})\5)?/;
/** Route registrations, mounts and tool aliases kept per project. */
export const WAYS_IN_HANDLER_CAP = 5000;
/** Same-extension files looked at to find what a hook script was copied from. */
export const HOOK_COPY_CANDIDATES = 500;
const TOOL_CALL_RE = /\.(?:tool|registerTool)\(\s*(['"`])([A-Za-z0-9_.\-/]{1,64})\1/g;
const TOOL_NAME_LINE_RE = /^\s*name:\s*(['"`])([A-Za-z0-9_.\-/]{1,64})\1\s*,?\s*$/;
const TOOL_NAME_INLINE_RE = /\bname:\s*(['"`])([A-Za-z0-9_.\-/]{1,64})\1/;
const GATE_CALL_RE = /\b(?:requireGate|checkGate)\(\s*(['"`])\^?([a-z][a-z0-9-]{0,63})\1/g;
export const GATE_CALL_CAP = 2000;

/** Gate names passed as a string literal to `requireGate(` or `checkGate(`. */
export function extractGateCalls(content: string): Array<{ gate: string; line: number }> {
  const out: Array<{ gate: string; line: number }> = [];
  if (!content.includes('Gate(')) return out;
  const lines = content.split('\n');
  for (let n = 0; n < lines.length && out.length < WAYS_IN_PER_FILE_CAP; n++) {
    const line = lines[n];
    if (!line.includes('Gate(') || line.length > WAYS_IN_LINE_MAX || COMMENT_ONLY_RE.test(line)) continue;
    GATE_CALL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = GATE_CALL_RE.exec(line)) !== null) out.push({ gate: `^${m[2]}`, line: n + 1 });
  }
  return out;
}

const COMMENT_ONLY_RE = /^\s*(?:\/\/|\/\*|\*)/;

function usableLines(content: string): string[] {
  return content.split('\n');
}

/** A line a pattern may run on: bounded, and not only a comment. */
function searchable(line: string): boolean {
  return line.length <= WAYS_IN_LINE_MAX && !COMMENT_ONLY_RE.test(line);
}

/**
 * The names a TS/JS source imports, each with the specifier it comes from:
 * `import a from`, `import { b, c as d } from`, on one line or as a block of
 * at most IMPORT_BLOCK_MAX lines. Line-level: a default export and a named one
 * are not told apart, which is all a "which file" answer needs.
 */
export function extractImportedNames(content: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!content.includes('import')) return out;
  const lines = usableLines(content);
  const take = (clause: string, spec: string): void => {
    for (const raw of clause.replace(/[{}]/g, ',').split(',')) {
      const part = raw.trim().replace(/^type\s+/, '');
      if (!part) continue;
      const name = / as\s+([A-Za-z_$][\w$]{0,63})$/.exec(part)?.[1] ?? (/^[A-Za-z_$][\w$]{0,63}$/.test(part) ? part : null);
      if (name && !out.has(name) && out.size < WAYS_IN_PER_FILE_CAP) out.set(name, spec);
    }
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!searchable(line) || !/^\s*import\b/.test(line) || /^\s*import\s*\(/.test(line)) continue;
    const from = IMPORT_FROM_RE.exec(line);
    if (from) {
      take(line.slice(line.indexOf('import') + 6, from.index), from[2]);
      continue;
    }
    if (!line.includes('{')) continue;
    let clause = line.slice(line.indexOf('import') + 6);
    for (let k = n + 1; k < lines.length && k <= n + IMPORT_BLOCK_MAX; k++) {
      const next = lines[k];
      if (next.length > WAYS_IN_LINE_MAX) break;
      const end = IMPORT_FROM_RE.exec(next);
      if (end) {
        take(`${clause},${next.slice(0, end.index)}`, end[2]);
        n = k;
        break;
      }
      if (/^\s*import\b/.test(next)) break;
      clause += `,${next}`;
    }
  }
  return out;
}

/** What `.command(` on this line is added to, from the text before it or, when it opens the line, from a line just above. */
function commandReceiver(lines: readonly string[], n: number, before: string): { assigned?: string; receiver: string } | null {
  let m = before.trim() === '' ? null : RECEIVER_RE.exec(before);
  if (!m && before.trim() === '') {
    for (let k = n - 1; k >= 0 && k >= n - CLI_RECEIVER_LOOKBACK; k--) {
      const prev = lines[k];
      if (prev.length > WAYS_IN_LINE_MAX) return null;
      if (prev.trim() === '' || COMMENT_ONLY_RE.test(prev)) continue;
      m = RECEIVER_LINE_RE.exec(prev);
      break;
    }
  }
  return m ? { ...(m[1] ? { assigned: m[1] } : {}), receiver: m[2] } : null;
}

/** The specifier a command's action comes from: a dynamic `import('...')`, or `.action(name)` with `name` imported in this file. */
function commandAction(lines: readonly string[], n: number, imported: () => Map<string, string>): string | undefined {
  for (let k = n; k < lines.length && k <= n + CLI_ACTION_LOOKAHEAD; k++) {
    const line = lines[k];
    if (line.length > WAYS_IN_LINE_MAX) continue;
    if (k > n && line.includes('.command(')) return undefined;
    if (line.includes('import(')) {
      const dynamic = DYNAMIC_IMPORT_RE.exec(line);
      if (dynamic) return dynamic[2];
    }
    if (line.includes('.action(')) {
      const named = ACTION_IDENT_RE.exec(line);
      if (named) return imported().get(named[1]);
    }
  }
  return undefined;
}

export interface CommandFound {
  /** The command's own first word. */
  name: string;
  line: number;
  /** The command it is a subcommand of, as a path of names (`agent roster`), when a line shows it. */
  parent?: string;
  /** The specifier its action is imported from, when the lines after it show one. */
  action?: string;
}

/**
 * Commander-style command names in a TS/JS source: the first word of each
 * `.command('name <args>')`. Empty unless the text mentions commander, yargs
 * or `new Command(`. A subcommand carries its `parent` when it is added to a
 * variable that an earlier `.command(` in the same file was assigned to
 * (`const taskCmd = program.command('task')`, then `taskCmd.command('ls')`),
 * and `action` when the lines up to the next `.command(` import its handler.
 */
export function extractCommandNames(content: string): CommandFound[] {
  const out: CommandFound[] = [];
  if (!content.includes('.command(') || !CLI_LIBRARY_RE.test(content)) return out;
  const lines = usableLines(content);
  const paths = new Map<string, string>();
  let importedNames: Map<string, string> | null = null;
  const imported = (): Map<string, string> => (importedNames ??= extractImportedNames(content));
  const add = (name: string, n: number, before: string, at: number): void => {
    const to = commandReceiver(lines, at, before);
    const parent = to ? paths.get(to.receiver) : undefined;
    if (to?.assigned && paths.size < WAYS_IN_PER_FILE_CAP) paths.set(to.assigned, parent ? `${parent} ${name}` : name);
    const action = commandAction(lines, n, imported);
    out.push({ name, line: n + 1, ...(parent ? { parent } : {}), ...(action ? { action } : {}) });
  };
  for (let n = 0; n < lines.length && out.length < WAYS_IN_PER_FILE_CAP; n++) {
    const line = lines[n];
    if (!line.includes('.command(') || !searchable(line)) continue;
    COMMAND_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let hit = false;
    let from = 0;
    while ((m = COMMAND_RE.exec(line)) !== null) {
      hit = true;
      add(m[2], n, line.slice(from, m.index), n);
      from = COMMAND_RE.lastIndex;
    }
    // `.command(` at the end of a line, the name on the next one.
    if (!hit && COMMAND_OPEN_RE.test(line) && n + 1 < lines.length && searchable(lines[n + 1])) {
      const next = COMMAND_NEXT_RE.exec(lines[n + 1]);
      if (next) {
        add(next[2], n + 1, line.slice(0, line.lastIndexOf('.command(')), n);
        out[out.length - 1].line = n + 2;
      }
    }
  }
  return out;
}

/**
 * Route registrations with a literal path in a TS/JS source
 * (`router.get('/x'`), and `.use('/prefix', name)` mounts.
 */
export function extractRouteCalls(content: string): { routes: Array<{ method: string; path: string; line: number }>; mounts: Array<{ prefix: string; name: string; line: number }> } {
  const routes: Array<{ method: string; path: string; line: number }> = [];
  const mounts: Array<{ prefix: string; name: string; line: number }> = [];
  if (!content.includes("('/") && !content.includes('("/') && !content.includes('(`/')) return { routes, mounts };
  const lines = usableLines(content);
  for (let n = 0; n < lines.length && routes.length + mounts.length < WAYS_IN_PER_FILE_CAP; n++) {
    const line = lines[n];
    if (!line.includes('(') || !searchable(line)) continue;
    let m: RegExpExecArray | null;
    ROUTE_CALL_RE.lastIndex = 0;
    while ((m = ROUTE_CALL_RE.exec(line)) !== null) routes.push({ method: m[1].toUpperCase(), path: m[3], line: n + 1 });
    if (!line.includes('.use(')) continue;
    MOUNT_RE.lastIndex = 0;
    while ((m = MOUNT_RE.exec(line)) !== null) mounts.push({ prefix: m[2], name: m[3], line: n + 1 });
  }
  return { routes, mounts };
}

/**
 * A table that maps a per-operation tool name to the tool that took it over:
 * lines of the form `old_name: { tool: 'family', op: 'x' }` (or with no `op`).
 */
export function extractToolAliases(content: string): Array<{ name: string; tool: string; op?: string }> {
  const out: Array<{ name: string; tool: string; op?: string }> = [];
  if (!content.includes('tool:')) return out;
  const lines = usableLines(content);
  for (let n = 0; n < lines.length && out.length < WAYS_IN_PER_FILE_CAP; n++) {
    const line = lines[n];
    if (!line.includes('tool:') || !searchable(line)) continue;
    const m = TOOL_ALIAS_RE.exec(line);
    if (m) out.push({ name: m[2], tool: m[4], ...(m[6] ? { op: m[6] } : {}) });
  }
  return out;
}

/**
 * MCP tool names registered with a string literal in a TS/JS source:
 * `.tool('name'`, `.registerTool('name'`, and `name: 'literal'` followed by
 * `inputSchema` on the same line or within the next lines of the same object.
 */
export function extractToolNames(content: string): Array<{ name: string; line: number }> {
  const out: Array<{ name: string; line: number }> = [];
  const hasSchema = content.includes('inputSchema');
  if (!hasSchema && !content.includes('.tool(') && !content.includes('.registerTool(')) return out;
  const seen = new Set<string>();
  const add = (name: string, line: number): void => {
    if (seen.has(name) || out.length >= WAYS_IN_PER_FILE_CAP) return;
    seen.add(name);
    out.push({ name, line });
  };
  const lines = usableLines(content);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!searchable(line)) continue;
    if (line.includes('ool(')) {
      TOOL_CALL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = TOOL_CALL_RE.exec(line)) !== null) add(m[2], n + 1);
    }
    if (!hasSchema || !line.includes('name:')) continue;
    if (line.includes('inputSchema')) {
      const inline = TOOL_NAME_INLINE_RE.exec(line);
      if (inline) add(inline[2], n + 1);
      continue;
    }
    const own = TOOL_NAME_LINE_RE.exec(line);
    if (!own) continue;
    for (let k = n + 1; k < lines.length && k <= n + TOOL_SCHEMA_LOOKAHEAD; k++) {
      const next = lines[k];
      if (next.length > WAYS_IN_LINE_MAX) continue;
      // Another `name:` literal first: this one was a property, not a tool.
      if (TOOL_NAME_LINE_RE.test(next)) break;
      if (/^\s*inputSchema\b/.test(next)) {
        add(own[2], n + 1);
        break;
      }
    }
  }
  return out;
}

function readSmall(root: string, rel: string, max: number): string | null {
  const abs = path.join(root, rel);
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile() || st.size > max) return null;
    return readProjectText(abs, root, { maxBytes: max });
  } catch {
    return null;
  }
}

function readJsonObject(root: string, rel: string): Record<string, unknown> | null {
  const text = readSmall(root, rel, CONFIG_JSON_MAX_BYTES);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(stripJsonComments(text));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Join root-relative posix parts; null when the result leaves the root. */
function joinInside(dir: string, rel: string): string | null {
  const joined = path.posix.normalize(dir ? `${dir}/${rel}` : rel);
  if (joined === '.' || joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) return null;
  return joined.replace(/\/+$/, '');
}

const PLAIN_ID_RE = /^[\x21-\x7e]+(?: [\x21-\x7e]+)*$/;

function wayIn(kind: WayInKind, id: string): string | null {
  return PLAIN_ID_RE.test(id) ? parseWayIn(`${kind}:${id}`)?.text ?? null : null;
}

/**
 * The routes of one parsed portal.yaml as `http:` ways in. A route's value is
 * a list of gates, one gate, or an object with a `gates` list.
 */
export function routesToWaysIn(doc: unknown, file: string): DerivedWayIn[] {
  const routes = (doc as { routes?: unknown } | null)?.routes;
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) return [];
  const out: DerivedWayIn[] = [];
  for (const [route, value] of Object.entries(routes as Record<string, unknown>)) {
    const id = wayIn('http', route.trim().replace(/\s+/g, ' '));
    if (!id) continue;
    const listed = Array.isArray(value)
      ? value
      : value && typeof value === 'object'
        ? (value as { gates?: unknown }).gates
        : [value];
    const gates: string[] = [];
    for (const gate of Array.isArray(listed) ? listed : []) {
      if (typeof gate === 'string' && /^\^*[A-Za-z0-9][\w.-]{0,119}$/.test(gate)) gates.push(`^${gate.replace(/^\^+/, '')}`);
    }
    out.push({ id, kind: 'http', file, ...(gates.length > 0 ? { gates: [...new Set(gates)].sort() } : {}) });
    if (out.length >= WAYS_IN_PER_FILE_CAP) break;
  }
  return out;
}

const SCRIPT_TOKEN_RE = /[A-Za-z0-9_@.${}\-/]{1,300}\.(?:sh|bash|mjs|cjs|js|ts|py)\b/g;

/**
 * The hook entries of one parsed `hooks.json` or settings file as `hook:`
 * ways in: `hook:<Event>` or `hook:<Event>(<matcher>)`. `resolveScript` maps a
 * script token of the command to a project file, or null. `sourceOf` answers
 * the file that script was copied from, when there is one: it becomes the
 * entry's `handler`.
 */
export function hooksToWaysIn(
  doc: unknown,
  file: string,
  resolveScript: (token: string) => string | null,
  sourceOf: (script: string) => string | null = () => null,
): DerivedWayIn[] {
  const hooks = (doc as { hooks?: unknown } | null)?.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return [];
  const out: DerivedWayIn[] = [];
  const seen = new Set<string>();
  for (const [event, groups] of Object.entries(hooks as Record<string, unknown>)) {
    if (!/^[A-Za-z]{1,40}$/.test(event) || !Array.isArray(groups)) continue;
    for (const group of groups.slice(0, 200)) {
      if (!group || typeof group !== 'object') continue;
      const g = group as { matcher?: unknown; hooks?: unknown };
      const matcher = typeof g.matcher === 'string' && g.matcher.length <= 80 && /^[\x21-\x7e]+$/.test(g.matcher) ? g.matcher : '';
      const id = wayIn('hook', matcher ? `${event}(${matcher})` : event);
      if (!id) continue;
      for (const h of Array.isArray(g.hooks) ? g.hooks.slice(0, 50) : []) {
        const command = h && typeof h === 'object' ? (h as { command?: unknown }).command : undefined;
        let target = file;
        if (typeof command === 'string' && command.length <= 2000) {
          SCRIPT_TOKEN_RE.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = SCRIPT_TOKEN_RE.exec(command)) !== null) {
            const hit = resolveScript(m[0]);
            if (hit) {
              target = hit;
              break;
            }
          }
        }
        const key = `${id}\u0000${target}`;
        if (seen.has(key) || out.length >= WAYS_IN_PER_FILE_CAP) continue;
        seen.add(key);
        const source = target === file ? null : sourceOf(target);
        out.push({ id, kind: 'hook', file: target, ...(source && source !== target ? { handler: source } : {}) });
      }
    }
  }
  return out;
}

function isCodeFile(rel: string): boolean {
  if (rel.endsWith('.d.ts')) return false;
  const dot = rel.lastIndexOf('.');
  return dot > rel.lastIndexOf('/') && IMPORT_EDGE_EXTENSIONS.includes(rel.slice(dot));
}

function baseName(rel: string): string {
  return rel.slice(rel.lastIndexOf('/') + 1);
}

function dirName(rel: string): string {
  const slash = rel.lastIndexOf('/');
  return slash === -1 ? '' : rel.slice(0, slash);
}

export interface ScanWaysInOptions {
  /** Files to leave out of the source scan (tests, fixtures). */
  skip?: (file: string) => boolean;
  /** Root-relative portal files. Default: every listed file named `portal.yaml`. */
  portalFiles?: readonly string[];
}

/**
 * Derive the ways in of a project from its file list (root-relative, forward
 * slashes). Reads source files, never writes.
 */
export function scanWaysIn(rootDir: string, files: readonly string[], opts: ScanWaysInOptions = {}): WaysInScan {
  const started = Date.now();
  const root = path.resolve(rootDir);
  const listed = new Set(files);
  const skip = opts.skip ?? (() => false);
  const found: DerivedWayIn[] = [];
  const gateCalls: GateCall[] = [];
  let scannedFiles = 0;
  let skipped = 0;
  let otherLanguages = 0;

  // ── http: portal routes ──
  const portals = opts.portalFiles ?? files.filter((f) => baseName(f) === 'portal.yaml' && !skip(f));
  for (const rel of portals) {
    if (!listed.has(rel)) continue;
    const text = readSmall(root, rel, PORTAL_MAX_BYTES);
    if (text === null) {
      skipped++;
      continue;
    }
    try {
      found.push(...routesToWaysIn(yaml.load(text), rel));
    } catch {
      // unparsable: the portal parser reports it; nothing is derived from it
    }
  }

  // ── cli: bin entries of workspace packages ──
  const packages = createImportResolver(root, files).packages;
  for (const [name, dir] of Object.entries(packages)) {
    const manifest = dir ? `${dir}/package.json` : 'package.json';
    const bin = readJsonObject(root, manifest)?.bin;
    const entries: Array<[string, unknown]> =
      typeof bin === 'string'
        ? [[name.slice(name.lastIndexOf('/') + 1), bin]]
        : bin && typeof bin === 'object' && !Array.isArray(bin)
          ? Object.entries(bin as Record<string, unknown>)
          : [];
    for (const [binName, target] of entries.slice(0, 100)) {
      const id = wayIn('cli', binName);
      if (!id || typeof target !== 'string') continue;
      const at = joinInside(dir, target.replace(/\\/g, '/'));
      // The built file is rarely listed; its source under src/ is tried next.
      const source = at ? at.replace(/(^|\/)dist\//, '$1src/').replace(/\.(?:m|c)?js$/, '.ts') : null;
      const file = at && listed.has(at) ? at : source && listed.has(source) ? source : manifest;
      found.push({ id, kind: 'cli', file });
    }
  }

  // ── hook: hooks.json and project settings ──
  // A plugin or an installer ships a COPY of a hook script; the script is written somewhere else in the project.
  // The source is the one listed file with the same extension and the same bytes outside the hooks' own folder.
  const sizesByExt = new Map<string, Array<{ rel: string; size: number }>>();
  const copies = new Map<string, string | null>();
  const copiedFrom = (script: string, home: string): string | null => {
    const key = `${home}\u0000${script}`;
    const known = copies.get(key);
    if (known !== undefined) return known;
    let answer: string | null = null;
    const dot = script.lastIndexOf('.');
    const ext = dot > script.lastIndexOf('/') ? script.slice(dot) : '';
    const own = ext ? readSmall(root, script, WAYS_IN_MAX_FILE_BYTES) : null;
    if (own !== null && own.length > 0) {
      let sized = sizesByExt.get(ext);
      if (!sized) {
        sized = [];
        for (const f of files) {
          if (sized.length >= HOOK_COPY_CANDIDATES) break;
          if (!f.endsWith(ext) || skip(f) || /(?:^|\/)\.(?:claude|cursor)\/hooks\//.test(f)) continue;
          try {
            const st = fs.lstatSync(path.join(root, f));
            if (st.isFile()) sized.push({ rel: f, size: st.size });
          } catch {
            // unreadable: not a candidate
          }
        }
        sizesByExt.set(ext, sized);
      }
      const size = Buffer.byteLength(own);
      const same: string[] = [];
      for (const c of sized) {
        if (c.size !== size || c.rel === script || (home && c.rel.startsWith(home))) continue;
        if (readSmall(root, c.rel, WAYS_IN_MAX_FILE_BYTES) === own) same.push(c.rel);
        if (same.length > 1) break;
      }
      if (same.length === 1) answer = same[0];
    }
    copies.set(key, answer);
    return answer;
  };
  for (const rel of files) {
    const base = baseName(rel);
    const isSettings = rel === '.claude/settings.json';
    if ((base !== 'hooks.json' && !isSettings) || skip(rel)) continue;
    const doc = readJsonObject(root, rel);
    if (!doc) {
      skipped++;
      continue;
    }
    const dir = dirName(rel);
    // A plugin keeps hooks.json in `hooks/`; its root is the folder above.
    const pluginRoot = baseName(dir) === 'hooks' ? dirName(dir) : dir;
    const home = pluginRoot ? `${pluginRoot}/` : dir ? `${dir}/` : '';
    const resolveScript = (token: string): string | null => {
      let t = token;
      const plugin = /^\$\{?CLAUDE_PLUGIN_ROOT\}?\//.exec(t);
      if (plugin) t = `${pluginRoot ? `${pluginRoot}/` : ''}${t.slice(plugin[0].length)}`;
      // `"$CLAUDE_PROJECT_DIR"/x.sh` leaves `/x.sh`: both forms are root-relative.
      else t = t.replace(/^\$\{?CLAUDE_PROJECT_DIR\}?\//, '').replace(/^\/+/, '');
      if (t.includes('$')) return null;
      const fromRoot = joinInside('', t);
      if (fromRoot && listed.has(fromRoot)) return fromRoot;
      const beside = joinInside(dir, t);
      return beside && listed.has(beside) ? beside : null;
    };
    found.push(...hooksToWaysIn(doc, rel, resolveScript, (script) => copiedFrom(script, home)));
  }

  // ── cli and mcp: TS/JS source ──
  const resolver = createImportResolver(root, files);
  const resolved = (from: string, spec: string | undefined): string | null => {
    if (!spec) return null;
    const hit = resolver.resolve(from, spec);
    return hit.kind === 'resolved' && hit.path !== from && listed.has(hit.path) ? hit.path : null;
  };
  const httpRoutes = found.filter((f) => f.kind === 'http');
  const routeCalls: Array<{ method: string; path: string; file: string }> = [];
  const mounts: Array<{ prefix: string; target: string }> = [];
  const tools: Array<{ name: string; file: string; line: number }> = [];
  const aliases = new Map<string, { tool: string; op?: string }>();
  const otherCode = /\.(?:py|go|rs|rb|java|kt|kts|swift|cs|php|scala|dart|ex|exs|lua)$/;
  for (const rel of files) {
    if (skip(rel)) continue;
    if (!isCodeFile(rel)) {
      if (otherCode.test(rel)) otherLanguages++;
      continue;
    }
    const content = readSmall(root, rel, WAYS_IN_MAX_FILE_BYTES);
    if (content === null) {
      skipped++;
      continue;
    }
    scannedFiles++;
    for (const c of extractCommandNames(content)) {
      const id = (c.parent ? wayIn('cli', `${c.parent} ${c.name}`) : null) ?? wayIn('cli', c.name);
      const handler = resolved(rel, c.action);
      if (id) found.push({ id, kind: 'cli', file: rel, line: c.line, ...(handler ? { handler } : {}) });
    }
    for (const t of extractToolNames(content)) tools.push({ name: t.name, file: rel, line: t.line });
    for (const a of extractToolAliases(content)) {
      if (!aliases.has(a.name) && aliases.size < WAYS_IN_HANDLER_CAP) aliases.set(a.name, { tool: a.tool, ...(a.op ? { op: a.op } : {}) });
    }
    if (httpRoutes.length > 0 && routeCalls.length + mounts.length < WAYS_IN_HANDLER_CAP) {
      const calls = extractRouteCalls(content);
      for (const r of calls.routes) routeCalls.push({ method: r.method, path: r.path, file: rel });
      if (calls.mounts.length > 0) {
        const imported = extractImportedNames(content);
        // A router made in the mounting file is mounted from that file.
        for (const m of calls.mounts) mounts.push({ prefix: m.prefix, target: resolved(rel, imported.get(m.name)) ?? rel });
      }
    }
    if (gateCalls.length < GATE_CALL_CAP) {
      for (const g of extractGateCalls(content)) gateCalls.push({ gate: g.gate, file: rel, line: g.line });
    }
  }

  // ── mcp: the family form. A per-operation name a `{ tool, op }` table maps is recorded as `<tool>#<op>`. ──
  const toolSeen = new Set<string>();
  for (const t of tools) {
    const to = aliases.get(t.name);
    const id = wayIn('mcp', to ? (to.op ? `${to.tool}#${to.op}` : to.tool) : t.name);
    if (!id || toolSeen.has(`${id}\u0000${t.file}`)) continue;
    toolSeen.add(`${id}\u0000${t.file}`);
    found.push({ id, kind: 'mcp', file: t.file, line: t.line });
  }

  // ── http: the file a route's path is registered in, directly or under one mount. Two files that both fit name none. ──
  if (httpRoutes.length > 0 && routeCalls.length > 0) {
    const plain = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, '') : p) || '/';
    const byFile = new Map<string, Set<string>>();
    for (const r of routeCalls) {
      const key = `${r.method} ${plain(r.path)}`;
      const set = byFile.get(r.file);
      if (set) set.add(key);
      else byFile.set(r.file, new Set([key]));
    }
    const registers = (file: string, method: string, p: string): boolean => {
      const set = byFile.get(file);
      return set !== undefined && (set.has(`${method} ${p}`) || set.has(`ALL ${p}`));
    };
    for (const w of httpRoutes) {
      const space = w.id.indexOf(' ');
      if (space === -1) continue;
      const method = w.id.slice('http:'.length, space).toUpperCase();
      const route = plain(w.id.slice(space + 1));
      const fits = new Set<string>();
      for (const file of byFile.keys()) if (registers(file, method, route)) fits.add(file);
      for (const m of mounts) {
        const prefix = plain(m.prefix);
        if (route !== prefix && !route.startsWith(`${prefix === '/' ? '' : prefix}/`)) continue;
        if (registers(m.target, method, plain(route.slice(prefix === '/' ? 0 : prefix.length) || '/'))) fits.add(m.target);
      }
      if (fits.size === 1) w.handler = [...fits][0];
    }
  }

  const byKind = { http: 0, cli: 0, mcp: 0, hook: 0 };
  for (const f of found) if (f.kind in byKind) byKind[f.kind as keyof typeof byKind]++;

  const notScanned = [
    'ui, file and job ways in are never derived: record them in a .purpose ways_in list',
    'cli and mcp ways in are read from TypeScript and JavaScript only' +
      (otherLanguages > 0 ? ` (${otherLanguages} source file${otherLanguages === 1 ? '' : 's'} in other languages not read)` : ''),
    'a command or tool whose name is not a string literal is not seen; a subcommand is recorded with its parent only when it is added to a variable a command in the same file was assigned to; a word a command takes as an argument is not a subcommand',
    'a command is tied to the file its action is imported from only when the lines up to the next command show the import; otherwise to the file that registers it',
    'a tool is recorded as <tool>#<op> only when a { tool, op } table in the project maps its registered name',
    'http ways in are the routes written in portal.yaml; a route that exists only in code is not seen, and its handler is found only where a line registers its path as a string literal, directly or under one .use mount',
    'a hook script is tied to the file it was copied from only when exactly one other project file has the same bytes',
    ...(skipped > 0 ? [`${skipped} file${skipped === 1 ? '' : 's'} not read (over the size cap, a symbolic link, or unreadable)`] : []),
  ];

  return { found, gateCalls, byKind, scannedFiles, skipped, notScanned, ms: Date.now() - started };
}
