/**
 * Legacy tool-name migration (8.3.0) — rewrites pre-7.13 `paradigm_<family>_<op>`
 * names in project files users copied from old templates. The names still
 * dispatch (with a deprecation notice) until Paradigm 9.0 removes them.
 *
 * Surfaces: .paradigm/habits* (file or dir), .paradigm/protocols/**,
 * .paradigm/agents/**, .claude/skills/**, .claude/commands/**, CLAUDE.md and
 * AGENTS.md (outside the `paradigm:begin/end` managed region, which
 * `paradigm sync` owns).
 *
 * NOT in this step: .claude/settings{,.local}.json. Their permission lists are
 * rewritten by the separate legacy-permission-names step (permission-names.ts).
 * A permission cannot target an op, so `mcp__paradigm__paradigm_lore_record` →
 * `mcp__paradigm__paradigm_lore` widens a one-op grant to the whole family
 * (delete included). legacyPermissionEntries() reports those rewrites with
 * the widening note.
 *
 * Safe: each changed file is copied to .paradigm/backups/legacy-tool-names-<ts>/
 * before it is written. Idempotent: a second run finds nothing to change.
 * The text transform itself lives in paradigm-mcp (#legacy-tool-rewrite).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
// Relative-path import into bundled paradigm-mcp source (same pattern as legacy-names-audit).
import { rewriteLegacyToolNames, renamedLegacyTools, type LegacyRewriteOptions } from '../../../../paradigm-mcp/src/tools/legacy-tool-rewrite.js';
import { LEGACY_TOOL_MAP } from '../../../../paradigm-mcp/src/tools/legacy-tool-map.js';
import { safeCopyFile, safeMkdirAt, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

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

function rewriteFile(abs: string, rel: string): { text: string; count: number } | null {
  let text: string;
  try { text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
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
    safeMkdirAt(path.dirname(dest), { root: rootDir });
    safeCopyFile(src, dest, { root: rootDir });
  }
  for (const c of changes) writeStateFile(path.join(rootDir, c.file), c.next, { root: rootDir });
  return { changes, backupDir: path.relative(rootDir, backupDir).split(path.sep).join('/'), dryRun: false };
}

export interface LegacyPermissionEntry {
  /** Project-relative settings file */
  file: string;
  /** The allow/deny/ask list it sits in */
  list: 'allow' | 'deny' | 'ask';
  /** The entry as written, e.g. mcp__paradigm__paradigm_lore_record */
  entry: string;
  /** Family-level entry it would become, e.g. mcp__paradigm__paradigm_lore */
  familyEntry: string;
  /** The op this entry grants (absent for folded anchors) */
  op?: string;
  /** Other ops the family-level entry would ALSO allow */
  alsoAllows: string[];
  /** Human line with the widening note */
  note: string;
}

/**
 * Legacy names with a replacement in .claude/settings{,.local}.json permission
 * lists. Read-only: the legacy-permission-names step rewrites them, and leaves an
 * allow entry whose family form grants more until a person says yes. This reports
 * each with that note. Names with no replacement are not listed here.
 */
export function legacyPermissionEntries(rootDir: string): LegacyPermissionEntry[] {
  const renamed = renamedLegacyTools();
  const out: LegacyPermissionEntry[] = [];
  for (const name of ['settings.json', 'settings.local.json']) {
    const abs = path.join(rootDir, '.claude', name);
    let perms: Record<string, unknown> | undefined;
    try { perms = JSON.parse(fs.readFileSync(abs, 'utf8'))?.permissions; } catch { continue; }
    if (!perms || typeof perms !== 'object') continue;
    for (const list of ['allow', 'deny', 'ask'] as const) {
      const entries = perms[list];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (typeof entry !== 'string') continue;
        const m = entry.match(/^(mcp__\S*?__)?(paradigm_[a-z0-9_]+)$/);
        const t = m ? renamed[m[2]] : undefined;
        if (!m || !t) continue;
        const familyEntry = `${m[1] ?? ''}${t.tool}`;
        const familyOps = Object.values(LEGACY_TOOL_MAP).filter(x => x.tool === t.tool && x.op).map(x => x.op!);
        const alsoAllows = familyOps.filter(op => op !== t.op);
        const wider = list === 'allow' && alsoAllows.length > 0;
        out.push({
          file: `.claude/${name}`, list, entry, familyEntry, op: t.op, alsoAllows,
          note: wider
            ? `${entry} → ${familyEntry} replaces it and also allows ops: ${alsoAllows.join(', ')}; left until you decide (paradigm migrate --apply --allow-wider-permissions, or remove it)`
            : `${entry} → paradigm migrate rewrites it to ${familyEntry}`,
        });
      }
    }
  }
  return out;
}
