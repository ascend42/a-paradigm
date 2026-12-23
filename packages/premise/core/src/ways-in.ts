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
 *             mention commander, yargs or `new Command(`;
 *   - `mcp:`  tool registrations with a literal name in TS/JS: `.tool('name'`,
 *             `.registerTool('name'`, and an object whose `name: 'literal'`
 *             is followed within a few lines by `inputSchema`;
 *   - `hook:` the events of each `hooks.json` and of `.claude/settings.json`
 *             (`hooks: { <Event>: [{ matcher, hooks: [{ command }] }] }`),
 *             tied to the script the command names when that is a project file.
 *
 * Each entry names the file it enters. Who owns that file is #work-map's
 * business. The extractors are line-level patterns, as in #import-edges:
 * there is no compiler, so a name built at run time is not seen, a commander
 * subcommand is recorded by its own name without its parent, and a pattern
 * inside a string is read as code. `notScanned` says all of this in words, so
 * "none derived" is never read as "none".
 *
 * Bound: paths are root-relative and looked up in the caller's file list; a
 * symbolic link is never read; a source file over WAYS_IN_MAX_FILE_BYTES, a
 * config over CONFIG_JSON_MAX_BYTES and a line over WAYS_IN_LINE_MAX are
 * skipped; every pattern is bounded and runs on one line.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { parseWayIn, type WayInKind } from '@a-company/purpose-core';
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
 * Commander-style command names in a TS/JS source: the first word of each
 * `.command('name <args>')`. Empty unless the text mentions commander, yargs
 * or `new Command(`. A subcommand is returned by its own name.
 */
export function extractCommandNames(content: string): Array<{ name: string; line: number }> {
  const out: Array<{ name: string; line: number }> = [];
  if (!content.includes('.command(') || !CLI_LIBRARY_RE.test(content)) return out;
  const lines = usableLines(content);
  for (let n = 0; n < lines.length && out.length < WAYS_IN_PER_FILE_CAP; n++) {
    const line = lines[n];
    if (!line.includes('.command(') || !searchable(line)) continue;
    COMMAND_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let hit = false;
    while ((m = COMMAND_RE.exec(line)) !== null) {
      hit = true;
      out.push({ name: m[2], line: n + 1 });
    }
    // `.command(` at the end of a line, the name on the next one.
    if (!hit && COMMAND_OPEN_RE.test(line) && n + 1 < lines.length && searchable(lines[n + 1])) {
      const next = COMMAND_NEXT_RE.exec(lines[n + 1]);
      if (next) out.push({ name: next[2], line: n + 2 });
    }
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

function readSmall(abs: string, max: number): string | null {
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile() || st.size > max) return null;
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function readJsonObject(abs: string): Record<string, unknown> | null {
  const text = readSmall(abs, CONFIG_JSON_MAX_BYTES);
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
 * script token of the command to a project file, or null.
 */
export function hooksToWaysIn(doc: unknown, file: string, resolveScript: (token: string) => string | null): DerivedWayIn[] {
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
        out.push({ id, kind: 'hook', file: target });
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
    const text = readSmall(path.join(root, rel), PORTAL_MAX_BYTES);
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
    const bin = readJsonObject(path.join(root, manifest))?.bin;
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
  for (const rel of files) {
    const base = baseName(rel);
    const isSettings = rel === '.claude/settings.json';
    if ((base !== 'hooks.json' && !isSettings) || skip(rel)) continue;
    const doc = readJsonObject(path.join(root, rel));
    if (!doc) {
      skipped++;
      continue;
    }
    const dir = dirName(rel);
    // A plugin keeps hooks.json in `hooks/`; its root is the folder above.
    const pluginRoot = baseName(dir) === 'hooks' ? dirName(dir) : dir;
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
    found.push(...hooksToWaysIn(doc, rel, resolveScript));
  }

  // ── cli and mcp: TS/JS source ──
  const otherCode = /\.(?:py|go|rs|rb|java|kt|kts|swift|cs|php|scala|dart|ex|exs|lua)$/;
  for (const rel of files) {
    if (skip(rel)) continue;
    if (!isCodeFile(rel)) {
      if (otherCode.test(rel)) otherLanguages++;
      continue;
    }
    const content = readSmall(path.join(root, rel), WAYS_IN_MAX_FILE_BYTES);
    if (content === null) {
      skipped++;
      continue;
    }
    scannedFiles++;
    for (const c of extractCommandNames(content)) {
      const id = wayIn('cli', c.name);
      if (id) found.push({ id, kind: 'cli', file: rel, line: c.line });
    }
    for (const t of extractToolNames(content)) {
      const id = wayIn('mcp', t.name);
      if (id) found.push({ id, kind: 'mcp', file: rel, line: t.line });
    }
    if (gateCalls.length < GATE_CALL_CAP) {
      for (const g of extractGateCalls(content)) gateCalls.push({ gate: g.gate, file: rel, line: g.line });
    }
  }

  const byKind = { http: 0, cli: 0, mcp: 0, hook: 0 };
  for (const f of found) if (f.kind in byKind) byKind[f.kind as keyof typeof byKind]++;

  const notScanned = [
    'ui, file and job ways in are never derived: record them in a .purpose ways_in list',
    'cli and mcp ways in are read from TypeScript and JavaScript only' +
      (otherLanguages > 0 ? ` (${otherLanguages} source file${otherLanguages === 1 ? '' : 's'} in other languages not read)` : ''),
    'a command or tool whose name is not a string literal is not seen; a subcommand is recorded by its own name, without its parent',
    'http ways in are the routes written in portal.yaml; a route that exists only in code is not seen',
    ...(skipped > 0 ? [`${skipped} file${skipped === 1 ? '' : 's'} not read (over the size cap, a symbolic link, or unreadable)`] : []),
  ];

  return { found, gateCalls, byKind, scannedFiles, skipped, notScanned, ms: Date.now() - started };
}
