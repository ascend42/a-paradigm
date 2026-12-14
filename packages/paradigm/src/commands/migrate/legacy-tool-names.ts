/**
 * Legacy tool-name migration (8.3.0) — rewrites pre-7.13 `paradigm_<family>_<op>`
 * names in project files users copied from old templates. The names still
 * dispatch (with a deprecation notice) until Paradigm 9.0 removes them.
 *
 * Surfaces: .paradigm/habits* (file or dir), .paradigm/protocols/**,
 * .paradigm/agents/**, .claude/skills/**, .claude/commands/**, CLAUDE.md and
 * AGENTS.md (outside the `paradigm:begin/end` managed region, which
 * `paradigm sync` owns), and .claude/settings{,.local}.json permission lists.
 *
 * Safe: each changed file is copied to .paradigm/backups/legacy-tool-names-<ts>/
 * before it is written. Idempotent: a second run finds nothing to change.
 * The text transform itself lives in paradigm-mcp (#legacy-tool-rewrite).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
// Relative-path import into bundled paradigm-mcp source (same pattern as legacy-names-audit).
import { rewriteLegacyToolNames, type LegacyRewriteOptions } from '../../../../paradigm-mcp/src/tools/legacy-tool-rewrite.js';

export interface LegacyFileChange {
  /** Project-relative path */
  file: string;
  /** Legacy names replaced in it */
  count: number;
  /** New content (not written in dry-run) */
  next: string;
}

export interface LegacyMigrationResult {
  changes: LegacyFileChange[];
  backupDir: string | null;
  dryRun: boolean;
}

const TEXT_EXT = /\.(md|mdc|markdown|txt|ya?ml|agent|json)$/i;
const YAML_EXT = /\.(ya?ml|agent)$/i;
const BEGIN_RE = /^<!-- paradigm:begin\b.*-->\s*$/;
const END_RE = /^<!-- paradigm:end\s*-->\s*$/;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const st = fs.statSync(dir);
  if (st.isFile()) return [dir];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.isFile() && TEXT_EXT.test(e.name)) out.push(p);
  }
  return out;
}

/** Candidate files (absolute), excluding root instruction files and settings. */
function treeFiles(rootDir: string): string[] {
  const pd = path.join(rootDir, '.paradigm');
  const habits = fs.existsSync(pd) ? fs.readdirSync(pd).filter((n) => n.startsWith('habits')).map((n) => path.join(pd, n)) : [];
  return [
    ...habits,
    path.join(pd, 'protocols'),
    path.join(pd, 'agents'),
    path.join(rootDir, '.claude', 'skills'),
    path.join(rootDir, '.claude', 'commands'),
  ].flatMap(walk);
}

/** YAML: keep the file parseable — call form, then double quotes, then dotted form. */
function rewriteYaml(text: string): { text: string; count: number } {
  const count = (r: { replaced: Record<string, number> }) => Object.values(r.replaced).reduce((a, b) => a + b, 0);
  let parsesBefore = true;
  try { yaml.load(text); } catch { parsesBefore = false; }
  const tries: LegacyRewriteOptions[] = [{ form: 'call', quote: "'" }, { form: 'call', quote: '"' }, { form: 'dotted' }];
  for (const o of tries) {
    const r = rewriteLegacyToolNames(text, o);
    if (!parsesBefore) return { text: rewriteLegacyToolNames(text, { form: 'dotted' }).text, count: count(r) };
    try { yaml.load(r.text); return { text: r.text, count: count(r) }; } catch { /* next form */ }
  }
  return { text, count: 0 };
}

/** Markdown with a managed region: rewrite only outside it. */
function rewriteOutsideRegion(text: string): { text: string; count: number } {
  const lines = text.split('\n');
  let inside = false;
  let count = 0;
  let chunk: string[] = [];
  const out: string[] = [];
  const flush = () => {
    if (chunk.length === 0) return;
    const r = rewriteLegacyToolNames(chunk.join('\n'));
    count += Object.values(r.replaced).reduce((a, b) => a + b, 0);
    out.push(r.text);
    chunk = [];
  };
  for (const line of lines) {
    if (!inside && BEGIN_RE.test(line)) { flush(); inside = true; out.push(line); continue; }
    if (inside) { out.push(line); if (END_RE.test(line)) inside = false; continue; }
    chunk.push(line);
  }
  flush();
  return { text: out.join('\n'), count };
}

/** settings.json: rewrite permission entries only, dedupe, keep the rest. */
function rewriteSettings(text: string): { text: string; count: number } {
  let json: Record<string, unknown>;
  try { json = JSON.parse(text); } catch { return { text, count: 0 }; }
  const perms = json.permissions as Record<string, unknown> | undefined;
  if (!perms || typeof perms !== 'object') return { text, count: 0 };
  let count = 0;
  for (const key of ['allow', 'deny', 'ask']) {
    const list = perms[key];
    if (!Array.isArray(list)) continue;
    const next = list.map((s) => {
      if (typeof s !== 'string') return s;
      const r = rewriteLegacyToolNames(s);
      count += Object.values(r.replaced).reduce((a, b) => a + b, 0);
      return r.text;
    });
    perms[key] = [...new Set(next)];
  }
  return count === 0 ? { text, count } : { text: JSON.stringify(json, null, 2) + '\n', count };
}

function rewriteFile(abs: string, rel: string): { text: string; count: number } | null {
  let text: string;
  try { text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
  if (/^\.claude\/settings(\.local)?\.json$/.test(rel)) return rewriteSettings(text);
  if (rel === 'CLAUDE.md' || rel === 'AGENTS.md') return rewriteOutsideRegion(text);
  if (/\.json$/i.test(rel)) return null; // other JSON: leave alone
  if (YAML_EXT.test(rel)) return rewriteYaml(text);
  const r = rewriteLegacyToolNames(text);
  return { text: r.text, count: Object.values(r.replaced).reduce((a, b) => a + b, 0) };
}

/** Files that would change, with their new content. Read-only. */
export function scanLegacyToolNameFiles(rootDir: string): LegacyFileChange[] {
  const files = [
    ...treeFiles(rootDir),
    path.join(rootDir, 'CLAUDE.md'),
    path.join(rootDir, 'AGENTS.md'),
    path.join(rootDir, '.claude', 'settings.json'),
    path.join(rootDir, '.claude', 'settings.local.json'),
  ];
  const seen = new Set<string>();
  const out: LegacyFileChange[] = [];
  for (const abs of files) {
    if (seen.has(abs) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    seen.add(abs);
    const rel = path.relative(rootDir, abs).split(path.sep).join('/');
    const r = rewriteFile(abs, rel);
    if (r && r.count > 0 && r.text !== fs.readFileSync(abs, 'utf8')) out.push({ file: rel, count: r.count, next: r.text });
  }
  return out;
}

/** Rewrite legacy tool names in project files, backing up each changed file. */
export function migrateLegacyToolNames(rootDir: string, opts: { dryRun?: boolean; now?: Date } = {}): LegacyMigrationResult {
  const changes = scanLegacyToolNameFiles(rootDir);
  if (opts.dryRun || changes.length === 0) return { changes, backupDir: null, dryRun: !!opts.dryRun };
  const ts = (opts.now ?? new Date()).toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(rootDir, '.paradigm', 'backups', `legacy-tool-names-${ts}`);
  for (const c of changes) {
    const src = path.join(rootDir, c.file);
    const dest = path.join(backupDir, c.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
  for (const c of changes) fs.writeFileSync(path.join(rootDir, c.file), c.next, 'utf8');
  return { changes, backupDir: path.relative(rootDir, backupDir).split(path.sep).join('/'), dryRun: false };
}
