#!/usr/bin/env node
/**
 * migrate-legacy-tool-names.mjs — 8.3.0 sweep of shipped and user-facing
 * surfaces onto the grouped MCP form (`paradigm_<family>({op:'<op>'})`).
 *
 * Builds on scripts/migrate-tool-names.mjs (the 7.13 codemod): the same
 * LEGACY_TOOL_MAP parse (packages/paradigm-mcp/src/tools/legacy-tool-map.ts,
 * never hand-copied), the same rewrite forms (call / wrapped / bare / perm),
 * and fixed `args` merged into call forms. What this script adds is
 * format-aware rewriting so files keep compiling and parsing:
 *
 *   .ts/.tsx   only text INSIDE string literals, template segments and JSX
 *              text is rewritten (comments and identifiers are left alone).
 *              A literal whose whole content is one legacy name is an internal
 *              key (dispatch `case`, toolsCalled, breadcrumbs) and is skipped.
 *              Call-form op values take the quote the enclosing literal does
 *              not use.
 *   .json      prose values get markdown phrasing; call forms use ' (JSON-safe).
 *              A value that is exactly a legacy name becomes the call form,
 *              except in seed-habits.json, whose `tools` arrays are matched
 *              against toolsCalled (canonical LEGACY names) and must stay.
 *   .yaml/.yml/.agent/.protocol
 *              markdown phrasing (no `: ` is ever introduced into a plain
 *              scalar); call-form quotes avoid the enclosing YAML quote;
 *              exact quoted names are skipped.
 *   markdown / shell / other text: as the 7.13 codemod.
 *
 * Never rewritten: legacy-tool-map.ts and the doctor legacy-names audit
 * (internal keys by design), tests, CHANGELOG, lore/decisions/history/events/
 * reviews under .paradigm/, top-level reviews/, docs/specs and docs/private (dated design records), dist,
 * node_modules. Idempotent.
 *
 * Usage:
 *   node scripts/migrate-legacy-tool-names.mjs            # dry run, per-file counts
 *   node scripts/migrate-legacy-tool-names.mjs --write    # apply
 *   node scripts/migrate-legacy-tool-names.mjs --check    # exit 1 if anything would change
 *   node scripts/migrate-legacy-tool-names.mjs --write a.md b.ts   # explicit files
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  REPO_ROOT, loadLegacyMap, rewritableEntries, rewriteText,
} from './migrate-tool-names.mjs';

const require = createRequire(import.meta.url);

/** Shipped and user-facing surfaces (git-tracked files under these). */
export const SWEEP_TARGETS = [
  'README.md',
  'CLAUDE.md',
  'AGENTS.md',
  '.cursor',
  '.paradigm/protocols',
  '.paradigm/agents',
  '.paradigm/docs',
  'docs',
  'plugins',
  'packages/paradigm/templates',
  'packages/paradigm/README.md',
  'packages/paradigm/src',
  'packages/paradigm/platform-ui/src',
  'packages/paradigm-mcp/README.md',
  'packages/paradigm-mcp/src',
  'packages/site/src/content',
  'packages/university/src/content',
];

export const SWEEP_EXCLUDE = [
  // a verbatim record of older generator output (#managed-region); rewriting it would break the match
  /^packages\/paradigm\/src\/core\/ide-adapters\/legacy-generated-lines\.ts$/,
  // pages that hold an old name on purpose: the 9.0 migration guide shows it beside its replacement, the docs-check page
  // prints a real finding line, and the docs-check fixture exists to be found
  /^docs\/guides\/v9-migration\.md$/,
  /^docs\/commands\/docs-check\.md$/,
  /^packages\/paradigm\/src\/commands\/docs-check\/__fixtures__\//,
  /(^|\/)CHANGELOG[^/]*$/i,
  /(^|\/)\.paradigm\/(lore|history|events|decisions|reviews)\//,
  /^reviews\//,
  /^docs\/(private|specs)\//,
  /\.test\.[cm]?[jt]sx?$/,
  /(^|\/)__tests__\//,
  /(^|\/)(dist|node_modules)\//,
  /(^|\/)\.purpose$/,
  /^packages\/paradigm-mcp\/src\/tools\/legacy-tool-map\.ts$/,
  /^packages\/paradigm\/src\/commands\/doctor\/legacy-names-audit\.ts$/,
  // the removed 8.x seed habits as they shipped (#migrate-v9-steps); it holds the old names to recognise an unedited copy
  /^packages\/paradigm\/src\/commands\/migrate\/removed-seed-habits\.json$/,
];

const TEXT_EXT = new Set(['.md', '.mdc', '.mdx', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.sh', '.json', '.yaml', '.yml', '.agent', '.txt', '.protocol']);

export function listSweepFiles(root = REPO_ROOT) {
  const raw = execFileSync('git', ['ls-files', '-z', '--', ...SWEEP_TARGETS], { cwd: root, encoding: 'utf8' });
  return raw.split('\0').filter(Boolean)
    .filter(f => TEXT_EXT.has(path.extname(f)))
    .filter(f => !SWEEP_EXCLUDE.some(rx => rx.test(f)))
    .filter(f => fs.existsSync(path.join(root, f)));
}

/** True when the token at [start,end) is the whole content of a quoted string. */
function isExactQuoted(text, start, end) {
  const q = text[start - 1];
  return (q === '"' || q === "'") && text[end] === q;
}

/** The quote that is open at `start` on its line (YAML scalars), or ''. */
function openQuoteOnLine(text, start) {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  let open = '';
  for (let i = lineStart; i < start; i++) {
    const c = text[i];
    if (open === '"' && c === '\\') { i++; continue; }
    if (!open && (c === '"' || c === "'")) open = c;
    else if (c === open) open = '';
  }
  return open;
}

/**
 * Habit seeds: their `tools`/`contextTools` values are matched against
 * toolsCalled, which records canonical LEGACY names, so exact values stay.
 */
const HABIT_JSON = /(^|\/)seed-habits\.json$/;

/** `paradigm_x({op:'y', k:'v'})` for one map entry. */
export function callForm(t) {
  const pairs = [];
  if (t.op) pairs.push(`op:'${t.op}'`);
  for (const [k, v] of Object.entries(t.args ?? {})) pairs.push(`${k}:'${v}'`);
  return `${t.tool}({${pairs.join(', ')}})`;
}

const other = q => (q === "'" ? '"' : "'");

let ts = null;
function loadTs() {
  if (!ts) ts = require(require.resolve('typescript', { paths: [REPO_ROOT] }));
  return ts;
}

/** Rewrite only string-literal / template / JSX-text content of a TS(X) file. */
export function rewriteTsSource(text, file, map) {
  const t = loadTs();
  const keys = rewritableEntries(map);
  const kind = file.endsWith('.tsx') ? t.ScriptKind.TSX : t.ScriptKind.TS;
  const sf = t.createSourceFile(file, text, t.ScriptTarget.Latest, true, kind);
  const segs = [];
  const visit = node => {
    const k = node.kind;
    const s = node.getStart(sf);
    const e = node.getEnd();
    if (k === t.SyntaxKind.StringLiteral || k === t.SyntaxKind.NoSubstitutionTemplateLiteral) {
      segs.push({ s: s + 1, e: e - 1, q: text[s] });
    } else if (k === t.SyntaxKind.TemplateHead || k === t.SyntaxKind.TemplateMiddle) {
      segs.push({ s: s + 1, e: e - 2, q: '`' });
    } else if (k === t.SyntaxKind.TemplateTail) {
      segs.push({ s: s + 1, e: e - 1, q: '`' });
    } else if (k === t.SyntaxKind.JsxText) {
      segs.push({ s: node.pos, e: e, q: 'jsx' });
    }
    t.forEachChild(node, visit);
  };
  visit(sf);
  segs.sort((a, b) => b.s - a.s);
  let out = text;
  let count = 0;
  for (const seg of segs) {
    const inner = out.slice(seg.s, seg.e);
    if (seg.q !== 'jsx' && keys[inner]) continue; // internal key: dispatch case, toolsCalled, breadcrumb
    const quote = () => (seg.q === '`' || seg.q === 'jsx' ? "'" : other(seg.q));
    const r = rewriteText(inner, '.ts', map, { quote });
    if (!r.count) continue;
    if (seg.q === 'jsx' && /[{}]/.test(r.text) && !/[{}]/.test(inner)) continue; // never emit braces into JSX text
    out = out.slice(0, seg.s) + r.text + out.slice(seg.e);
    count += r.count;
  }
  return { text: out, count };
}

/** Rewrite one file's text by format. Returns { text, count }. */
export function rewriteFile(text, file, map) {
  const ext = path.extname(file);
  if (ext === '.ts' || ext === '.tsx') return rewriteTsSource(text, file, map);
  if (ext === '.json') {
    const r = rewriteText(text, '.md', map, { skip: isExactQuoted, quote: () => "'" });
    if (HABIT_JSON.test(file)) return r;
    // A value that is exactly a legacy name (e.g. a tool-reference `name`) becomes the call form.
    const entries = rewritableEntries(map);
    let n = 0;
    const out = r.text.replace(/"(paradigm_[a-z0-9_]+)"/g, (full, key) => {
      if (!entries[key]) return full;
      n++;
      return `"${callForm(entries[key])}"`;
    });
    return { text: out, count: r.count + n };
  }
  if (ext === '.yaml' || ext === '.yml' || ext === '.agent' || ext === '.protocol') {
    return rewriteText(text, '.md', map, {
      skip: isExactQuoted,
      quote: (src, start) => other(openQuoteOnLine(src, start) || '"'),
    });
  }
  return rewriteText(text, ext, map);
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const check = args.includes('--check');
  const explicit = args.filter(a => !a.startsWith('--'));
  const map = loadLegacyMap();
  const files = explicit.length ? explicit : listSweepFiles();
  let total = 0;
  let changed = 0;
  for (const f of files) {
    const abs = path.resolve(REPO_ROOT, f);
    const src = fs.readFileSync(abs, 'utf8');
    const { text, count } = rewriteFile(src, f, map);
    if (count === 0 || text === src) continue;
    total += count;
    changed++;
    process.stdout.write(`${String(count).padStart(5)}  ${f}\n`);
    if (write) fs.writeFileSync(abs, text, 'utf8');
  }
  process.stdout.write(`${write ? 'rewrote' : 'would rewrite'} ${total} reference(s) in ${changed} file(s)\n`);
  if (check && changed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
