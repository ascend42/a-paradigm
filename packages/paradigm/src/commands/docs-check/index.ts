/**
 * paradigm docs check [paths...]
 *
 * Reads this project's docs and lists names of things that no longer exist:
 * commands, MCP tools and ops, hook scripts, config keys, and old versions
 * presented as current. Read-only. Exit 1 when anything is found.
 *
 * What is read (default): README.md, docs/**, .paradigm/docs/**,
 * .paradigm/specs/**, plugins/<name>/skills/<skill>/SKILL.md, the text
 * sources under pages/, and university notes, quizzes and paths. History is
 * skipped: changelogs, lore, research, design specs, and any file whose first
 * lines mark it superseded or historical. `.paradigm/docs-check-allow.yaml`
 * changes what is read, names more history, and allows single names.
 *
 * Symbol: #docs-check
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { minimatch } from 'minimatch';
import type { Command } from 'commander';
import { dim, json as jsonOut, out } from '../../utils/cli-output.js';
import { paradigmConfigSchema } from '../../core/config-schema.js';
import { CLI_VERSION } from '../migrate/detector.js';
import {
  checkText,
  commandTreeOf,
  countByKind,
  markedHistory,
  type AllowEntry,
  type CommandNode,
  type ConfigKeys,
  type DocsFinding,
} from './check.js';

export const ALLOW_FILE = '.paradigm/docs-check-allow.yaml';

/** What is read when the allow file names no `include`. */
export const DEFAULT_INCLUDE: readonly string[] = Object.freeze([
  'README.md',
  'docs/**/*.md',
  '.paradigm/docs/**/*.md',
  '.paradigm/specs/**/*.md',
  'plugins/*/skills/**/SKILL.md',
  'plugins/*/README.md',
  'packages/*/README.md',
  'pages/facts.json',
  'pages/content/**/*.{md,json,txt}',
  'pages/captures/**/*.txt',
  'packages/university/src/content/**/*.{md,yaml,yml}',
  '.paradigm/university/**/*.{md,yaml,yml}',
]);

/** Records of the past, skipped whole. A design spec describes the day it was written. */
export const DEFAULT_HISTORY: readonly string[] = Object.freeze([
  '**/CHANGELOG.md',
  '**/lore/**',
  '**/research/**',
  '**/decisions/**',
  'docs/specs/**',
  'docs/private/**',
  'docs/competitive/**',
  'docs/runbooks/**',
  '**/node_modules/**',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build-out', '.next', 'coverage']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface DocsCheckOptions {
  json?: boolean;
  root?: string;
}

export interface DocsCheckResult {
  root: string;
  version: string;
  filesChecked: number;
  filesSkippedAsHistory: number;
  findings: DocsFinding[];
  byKind: Record<string, number>;
  /** Problems reading the allow file. The check still runs with the defaults. */
  notes: string[];
}

interface AllowFile {
  include?: unknown;
  history?: unknown;
  allow?: unknown;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 300) : []);

function readAllowFile(root: string, notes: string[]): { include: string[]; history: string[]; allow: AllowEntry[] } {
  const empty = { include: [] as string[], history: [] as string[], allow: [] as AllowEntry[] };
  const file = path.join(root, ALLOW_FILE);
  if (!fs.existsSync(file)) return empty;
  let parsed: AllowFile | null;
  try {
    parsed = yaml.load(fs.readFileSync(file, 'utf8')) as AllowFile | null;
  } catch (e) {
    notes.push(`${ALLOW_FILE} does not parse (${(e as Error).message.split('\n')[0].slice(0, 120)}): the defaults were used.`);
    return empty;
  }
  if (!parsed || typeof parsed !== 'object') return empty;
  const allow: AllowEntry[] = [];
  for (const entry of Array.isArray(parsed.allow) ? parsed.allow : []) {
    if (typeof entry === 'string') allow.push({ name: entry });
    else if (entry && typeof entry === 'object' && typeof (entry as { name?: unknown }).name === 'string') {
      const e = entry as { name: string; file?: unknown };
      const glob = typeof e.file === 'string' ? e.file : null;
      allow.push({ name: e.name, ...(glob ? { inFile: (f: string) => minimatch(f, glob, { dot: true }) } : {}) });
    }
  }
  return { include: strings(parsed.include), history: strings(parsed.history), allow };
}

/** Every file under `root` as a forward-slash relative path. Symbolic links are not followed. */
function walk(root: string): string[] {
  const found: string[] = [];
  const visit = (dir: string, rel: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) visit(path.join(dir, e.name), r);
      } else if (e.isFile()) found.push(r);
    }
  };
  visit(root, '');
  return found.sort();
}

/** The sections of the config schema whose keys are known, read from the schema itself. */
export function configKeysFromSchema(): ConfigKeys {
  const keys: Record<string, string[]> = {};
  const shape = (paradigmConfigSchema as unknown as { shape: Record<string, unknown> }).shape;
  for (const [section, schema] of Object.entries(shape)) {
    let inner = schema as { unwrap?: () => unknown; shape?: Record<string, unknown> };
    for (let i = 0; i < 3 && inner && typeof inner.unwrap === 'function' && !inner.shape; i++) inner = inner.unwrap() as typeof inner;
    if (inner && inner.shape && typeof inner.shape === 'object') keys[section] = Object.keys(inner.shape);
  }
  return keys;
}

/**
 * Check a project's docs. `paths` narrows the run to those files or folders
 * (relative to the root); history is still skipped unless a path names the
 * file itself. Reads only.
 */
export function runDocsCheck(root: string, tree: CommandNode, paths: readonly string[] = [], version: string = CLI_VERSION): DocsCheckResult {
  const notes: string[] = [];
  const allowFile = readAllowFile(root, notes);
  const include = allowFile.include.length > 0 ? allowFile.include : [...DEFAULT_INCLUDE];
  const history = [...DEFAULT_HISTORY, ...allowFile.history];
  const named = paths.map((p) => path.relative(root, path.resolve(root, p)).split(path.sep).join('/')).filter((p) => p && !p.startsWith('..'));
  if (named.length < paths.length) notes.push('A path outside this project was left out.');

  const all = walk(root);
  const matches = (file: string, globs: readonly string[]): boolean => globs.some((g) => minimatch(file, g, { dot: true }));
  const isText = (file: string): boolean => /\.(mdx?|ya?ml|json|txt)$/i.test(file);
  const candidates = named.length > 0
    ? all.filter((f) => isText(f) && named.some((p) => f === p || f.startsWith(`${p.replace(/\/$/, '')}/`)))
    : all.filter((f) => matches(f, include));

  const configKeys = configKeysFromSchema();
  const findings: DocsFinding[] = [];
  let checked = 0;
  let skipped = 0;
  for (const file of candidates) {
    const exact = named.includes(file);
    if (!exact && matches(file, history)) { skipped++; continue; }
    let text: string;
    try {
      const abs = path.join(root, file);
      if (fs.statSync(abs).size > MAX_FILE_BYTES) { notes.push(`${file} is over 2 MB and was not read.`); continue; }
      text = fs.readFileSync(abs, 'utf8');
    } catch { continue; }
    if (!exact && markedHistory(text)) { skipped++; continue; }
    checked++;
    findings.push(...checkText(file, text, { tree, version, configKeys, allow: allowFile.allow }));
  }
  return { root, version, filesChecked: checked, filesSkippedAsHistory: skipped, findings, byKind: countByKind(findings), notes };
}

const KIND_ORDER = ['command', 'tool', 'tool-op', 'hook', 'config-key', 'version'];

export function formatDocsCheck(r: DocsCheckResult): string[] {
  const lines: string[] = [];
  for (const f of r.findings) lines.push(`${f.file}:${f.line}  ${f.kind}  ${f.name}${f.suggestion ? `  ->  ${f.suggestion}` : ''}`);
  if (lines.length > 0) lines.push('');
  const kinds = KIND_ORDER.filter((k) => r.byKind[k]).map((k) => `${k} ${r.byKind[k]}`).join(', ');
  const files = new Set(r.findings.map((f) => f.file)).size;
  lines.push(
    r.findings.length === 0
      ? `docs check: 0 stale names in ${r.filesChecked} file${r.filesChecked === 1 ? '' : 's'} (${r.filesSkippedAsHistory} skipped as history).`
      : `docs check: ${r.findings.length} stale name${r.findings.length === 1 ? '' : 's'} in ${files} of ${r.filesChecked} file${r.filesChecked === 1 ? '' : 's'} (${kinds}); ${r.filesSkippedAsHistory} skipped as history.`,
  );
  return lines;
}

export async function docsCheckCommand(paths: string[], options: DocsCheckOptions, program: Command): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const result = runDocsCheck(root, commandTreeOf(program), paths);
  if (result.findings.length > 0) process.exitCode = 1;
  if (options.json) {
    jsonOut({ version: result.version, filesChecked: result.filesChecked, filesSkippedAsHistory: result.filesSkippedAsHistory, total: result.findings.length, byKind: result.byKind, findings: result.findings, notes: result.notes });
    return;
  }
  for (const line of formatDocsCheck(result)) out(line);
  for (const n of result.notes) dim(n);
  if (result.findings.length > 0) {
    dim('It checks names, not meaning: a sentence with no command, tool, hook or key in it is not judged.');
    dim(`A line that says a thing was removed is not reported. To accept a name on purpose: ${ALLOW_FILE}`);
  }
}

/** The count `paradigm refactor docs quick` prints: the same check, as one line. Reads only. */
export function docsCheckSummary(root: string, program: Command): { total: number; files: number; filesChecked: number; byKind: Record<string, number>; line: string } {
  const r = runDocsCheck(root, commandTreeOf(program));
  const files = new Set(r.findings.map((f) => f.file)).size;
  const kinds = KIND_ORDER.filter((k) => r.byKind[k]).map((k) => `${k} ${r.byKind[k]}`).join(', ');
  const line = r.findings.length === 0
    ? `docs        ${r.filesChecked} checked | 0 stale names`
    : `docs        ${r.filesChecked} checked | ${r.findings.length} stale name${r.findings.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'} (${kinds}). The list: paradigm docs check`;
  return { total: r.findings.length, files, filesChecked: r.filesChecked, byKind: r.byKind, line };
}
