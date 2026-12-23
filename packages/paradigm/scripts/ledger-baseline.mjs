#!/usr/bin/env node
/**
 * ledger-baseline.mjs: the read-only baseline for the ledger spec
 * (docs/specs/ledger-trust-and-delivery.md, item 7). Not a test, not in CI.
 *
 * M1  Ripple answer size. A fixed sample of component symbols (sorted, every
 *     k-th). Each is asked of the real `paradigm_ripple` MCP tool, detailed
 *     format, and the answer text is measured.
 * M2  Past-commit recall. For each recent commit with 2+ changed source files,
 *     and each such file as the seed: does the ledger name the commit's other
 *     changed source files? Two arms over the same seeds: recorded only
 *     (owner, recorded edges, the files those name), and recorded plus derived
 *     (also the files that import the seed or that it imports, and the files
 *     of components one import edge from its owner). The derived arm needs a
 *     premise-core with the import scan (8.5.0 on); it is null before that.
 *     Beside recall, each arm reports PRECISION: of the files the ledger names
 *     for a seed, the share that did change in that commit (median, mean and
 *     p90 over the seeds whose named set is not empty; the share of seeds that
 *     name nothing is given apart). A ledger that names everything has high
 *     recall and precision near zero, so the two are read together.
 *
 * Usage:
 *   node packages/paradigm/scripts/ledger-baseline.mjs [root] [options]
 *
 * Re-measuring 8.5 against the 8.4.1 baseline (build first: `npm run build`),
 * from the repository root, asking M1 about the same symbols:
 *   node packages/paradigm/scripts/ledger-baseline.mjs \
 *     --cli-pkg packages/paradigm \
 *     --sample-from .paradigm/research/ledger-baseline-8.4.1.json \
 *     --label 8.5.0-pre
 * Without --cli-pkg the `paradigm` on PATH is measured, which is the installed
 * release, not this working tree.
 *
 *   root              project to measure (default: cwd)
 *   --label <name>    names the result: ledger-baseline-<name>.json (default:
 *                     the measured CLI's version). Give one whenever the
 *                     working tree is ahead of its version number, so the run
 *                     cannot land on an earlier release's file.
 *   --out <file>      result file (default: <root>/.paradigm/research/ledger-baseline-<label>.json)
 *   --force           overwrite an existing default-named result (a run with
 *                     neither --label nor --out refuses to)
 *   --cli-pkg <dir>   the @a-company/paradigm package whose dist/mcp.js and
 *                     premise-core are measured (default: the `paradigm` on PATH,
 *                     else this workspace's packages/paradigm)
 *   --sample <n>      M1 sample size (default 50)
 *   --sample-from <f> ask M1 about the symbols of an earlier result file, so a
 *                     before/after pair measures the same symbols (a new
 *                     component shifts the every-k-th sample)
 *   --commits <n>     M2 window of non-merge commits (default 300)
 *   --path-bases <m>  how M2 resolves a path a .purpose declares: "ancestors"
 *                     (the .purpose directory, every directory between it and
 *                     the root, then the root: the rule the product uses, and
 *                     the default) or "spec" (the .purpose directory, then the
 *                     root: the rule the 8.4.1 baseline was taken with)
 *   --quiet           no progress lines
 *
 * Nothing is written inside <root> except the result file (and not even that
 * with --out elsewhere). The MCP server writes session files and the import
 * scan into the project it serves, so M1 runs it against a throwaway copy:
 * the ledger files (.purpose, portal.yaml, .premise, the small parts of
 * .paradigm), plus the TS/JS sources and the package.json / tsconfig files the
 * import scan reads, so derived edges exist there as they do in the real
 * root. HOME points at a throwaway directory, the root's own
 * .paradigm/import-edges.json is never copied, and PARADIGM_IMPORT_EDGES_FILE
 * points the server's scan at the throwaway. M2's scan is taken in memory.
 * Each M1 answer's recorded edges are cross-checked against an in-process
 * aggregate of the real root.
 */

import { spawn, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

// ── Arguments ────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = { root: null, out: null, label: null, force: false, cliPkg: null, sample: 50, sampleFrom: null, commits: 300, pathBases: 'ancestors', quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') opts.out = argv[++i];
    else if (a === '--label') opts.label = argv[++i];
    else if (a === '--force') opts.force = true;
    else if (a === '--cli-pkg') opts.cliPkg = argv[++i];
    else if (a === '--sample') opts.sample = Number(argv[++i]);
    else if (a === '--sample-from') opts.sampleFrom = argv[++i];
    else if (a === '--commits') opts.commits = Number(argv[++i]);
    else if (a === '--path-bases') opts.pathBases = argv[++i];
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('--') && !opts.root) opts.root = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (opts.pathBases !== 'ancestors' && opts.pathBases !== 'spec') throw new Error(`--path-bases must be "ancestors" or "spec", not ${opts.pathBases}`);
  if (opts.label !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/.test(opts.label ?? '')) throw new Error('--label must be letters, digits, dots, dashes or underscores');
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  process.stdout.write(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0] + '*/\n');
  process.exit(0);
}
const say = (msg) => {
  if (!opts.quiet) process.stdout.write(`${msg}\n`);
};

const ROOT = fs.realpathSync(path.resolve(opts.root ?? process.cwd()));

// ── Which Paradigm is being measured ─────────────────────────────────────────

function findCliPackage() {
  if (opts.cliPkg) return fs.realpathSync(path.resolve(opts.cliPkg));
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const bin = path.join(dir, 'paradigm');
    if (!fs.existsSync(bin)) continue;
    // <pkg>/dist/index.js
    const pkg = path.dirname(path.dirname(fs.realpathSync(bin)));
    if (fs.existsSync(path.join(pkg, 'package.json'))) return pkg;
  }
  return path.resolve(SCRIPT_DIR, '..');
}

/** Walk up from `fromDir` looking for node_modules/<name>. */
function findModule(fromDir, name) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const CLI_PKG = findCliPackage();
const CLI_VERSION = JSON.parse(fs.readFileSync(path.join(CLI_PKG, 'package.json'), 'utf8')).version;
const MCP_BIN = path.join(CLI_PKG, 'dist', 'mcp.js');
if (!fs.existsSync(MCP_BIN)) throw new Error(`No MCP server at ${MCP_BIN} (build the package, or pass --cli-pkg)`);
const CORE_DIR = findModule(CLI_PKG, '@a-company/premise-core');
if (!CORE_DIR) throw new Error(`@a-company/premise-core not found from ${CLI_PKG}`);
const corePkg = JSON.parse(fs.readFileSync(path.join(CORE_DIR, 'package.json'), 'utf8'));
const core = await import(pathToFileURL(path.join(CORE_DIR, corePkg.main ?? 'dist/index.js')).href);

// The result file is settled before any work, so a run that would land on an
// earlier baseline stops here and not after ten minutes of measuring.
const LABEL = opts.label ?? CLI_VERSION;
const OUT_FILE = path.resolve(opts.out ?? path.join(ROOT, '.paradigm', 'research', `ledger-baseline-${LABEL}.json`));
if (!opts.out && !opts.label && !opts.force && fs.existsSync(OUT_FILE)) {
  throw new Error(
    `${OUT_FILE} exists and this run has no --label. A working tree ahead of its version number would overwrite the ${CLI_VERSION} baseline. Pass --label <name> (for example ${CLI_VERSION}-rerun), --out <file>, or --force.`,
  );
}

// ── Small helpers ────────────────────────────────────────────────────────────

const posix = (p) => p.split(path.sep).join('/');
const rel = (abs) => posix(path.relative(ROOT, abs));
const round = (n, d = 3) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null);

function quantile(values, q) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const median = (values) => quantile(values, 0.5);
const countBy = (values) => {
  const out = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
};
const share = (count, total) => (total === 0 ? null : round(count / total));

function git(args, cwd = ROOT) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

// ── The source filter ────────────────────────────────────────────────────────
// The team-gate hook's own filter (generated-hooks.ts, "Only fire for source
// files"), plus the spec's M2 exclusions and files no edit tool writes.

const NON_SOURCE_EXT = new Set([
  '.md', '.markdown', '.yaml', '.yml', '.json', '.txt', '.purpose', // the hook's list
  '.lock', '.log', '.snap', '.map', '.jsonl', '.csv', '.tsv',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns', '.svg', '.pdf',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.wav',
  '.zip', '.gz', '.tgz', '.db', '.sqlite', '.wasm', '.bin',
]);
const NON_SOURCE_DIR = /(^|\/)(docs|\.paradigm|\.warpline|\.claude|\.cursor|\.github|node_modules|dist)\//;

function isSource(file) {
  const base = path.posix.basename(file);
  if (base === '.purpose' || base === 'CHANGELOG.md' || base === 'package-lock.json') return false;
  if (base.startsWith('.')) return false; // dotfiles are config
  if (NON_SOURCE_EXT.has(path.posix.extname(base).toLowerCase())) return false;
  if (!base.includes('.')) return false; // LICENSE, Makefile and the like
  return !NON_SOURCE_DIR.test(file);
}

// ── The ledger as it stands ──────────────────────────────────────────────────

const aggregateStart = Date.now();
const aggregation = await core.aggregateFromDirectory(ROOT);
const index = core.buildSymbolIndex(aggregation);
const aggregateMs = Date.now() - aggregateStart;
const allSymbols = core.getAllSymbols ? core.getAllSymbols(index) : aggregation.symbols;
const components = core
  .getSymbolsByType(index, 'component')
  .filter((e) => e.declared !== false)
  .sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));

say(`[ledger-baseline] root ${ROOT}`);
say(`[ledger-baseline] paradigm ${CLI_VERSION} at ${CLI_PKG}, label ${LABEL}`);
say(`[ledger-baseline] ${allSymbols.length} symbols, ${components.length} declared components, aggregate ${aggregateMs} ms`);

// ── M1: ripple answer size ───────────────────────────────────────────────────

/** Every k-th of the sorted list, so the same ledger gives the same sample. */
function fixedSample(sorted, n) {
  if (sorted.length <= n) return { step: 1, picked: [...sorted] };
  const step = Math.floor(sorted.length / n);
  const picked = [];
  for (let i = 0; i < n; i++) picked.push(sorted[i * step]);
  return { step, picked };
}

/** The extensions the import scan reads (premise-core's list when it has one). */
const SCAN_EXTENSIONS = core.IMPORT_EDGE_EXTENSIONS ?? ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const WALK_PRUNE = new Set(['node_modules', '.git', '.warpline', '.build', '.loom']);

/** Root-relative files by directory walk, for a root git cannot list. Links are not followed. */
function walkFiles(root) {
  const out = [];
  const walk = (dir, relDir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const r = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!WALK_PRUNE.has(e.name)) walk(path.join(dir, e.name), r);
      } else if (e.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

/** The project's files as the product lists them: tracked plus untracked-not-ignored, else a walk. */
function projectFiles() {
  try {
    const listed = git(['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean).map(posix);
    if (listed.length > 0) return listed.filter((f) => fs.existsSync(path.join(ROOT, f))).sort();
  } catch {
    // not a git repository
  }
  return walkFiles(ROOT);
}

/** Copy the ledger's files and the scanned sources, and nothing heavy, so the server can write freely. */
function makeMirror() {
  const mirror = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-baseline-'));
  const project = path.join(mirror, 'project');
  const home = path.join(mirror, 'home');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  let listed;
  try {
    listed = git(['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  } catch {
    listed = [];
  }
  if (listed.length === 0) listed = walkFiles(ROOT);
  const ledgerFile = (f) => {
    const base = path.posix.basename(f);
    return base === '.purpose' || base.endsWith('.purpose') || base === 'portal.yaml' || base === '.premise';
  };
  // What the import scan reads: TS/JS sources, and the config files that name
  // workspace packages and path aliases. Without them every component reads
  // `no-owned-files` and M1 measures a recorded-only answer.
  const scanFile = (f) => {
    const base = path.posix.basename(f);
    return (
      SCAN_EXTENSIONS.includes(path.posix.extname(base)) ||
      base === 'package.json' ||
      base === 'pnpm-workspace.yaml' ||
      /^(?:tsconfig(?:\.[\w-]+)?|jsconfig)\.json$/.test(base)
    );
  };
  const inParadigmDir = (f) => f === '.paradigm' || f.startsWith('.paradigm/');
  // Every .purpose the aggregate read is copied even when git ignores it.
  const wanted = new Set(listed.filter((f) => !inParadigmDir(f) && (ledgerFile(f) || scanFile(f))));
  for (const abs of [...(aggregation.purposeFiles ?? []), ...(aggregation.portalFiles ?? [])]) {
    if (typeof abs === 'string') wanted.add(path.isAbsolute(abs) ? rel(abs) : posix(abs));
  }
  let copied = 0;
  let copiedSource = 0;
  for (const f of wanted) {
    const src = path.join(ROOT, f);
    let st;
    try {
      st = fs.lstatSync(src);
    } catch {
      continue;
    }
    // A link is not followed: it may point outside the root.
    if (!st.isFile()) continue;
    const dest = path.join(project, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    // The scan's warm path compares mtimes; keep them, so a mirror reads like the root.
    fs.utimesSync(dest, st.atime, st.mtime);
    if (ledgerFile(f)) copied++;
    else copiedSource++;
  }

  // .paradigm: config, flows, personas, university. Skip the bulk and the logs.
  const SKIP = new Set([
    'film', 'research', 'lore', 'work-log', 'events', 'history', 'tasks', 'backups', 'cache',
    '.sessions', 'orchestrations', 'decisions', 'notebooks', 'handoffs', 'sentinel', 'graphs',
    'session-breadcrumbs.json', 'session-breadcrumbs.prev.json', 'session-checkpoint.json',
    // Generated from the real root's file list; the mirror builds its own.
    'import-edges.json',
  ]);
  const paradigmDir = path.join(ROOT, '.paradigm');
  if (fs.existsSync(paradigmDir)) {
    fs.cpSync(paradigmDir, path.join(project, '.paradigm'), {
      recursive: true,
      filter: (src) => {
        const r = path.relative(paradigmDir, src);
        return r === '' || !SKIP.has(r.split(path.sep)[0]);
      },
    });
  }
  // The server writes its import scan only into a Paradigm project.
  fs.mkdirSync(path.join(project, '.paradigm'), { recursive: true });
  return { mirror, project, home, copied, copiedSource, importEdgesFile: path.join(mirror, 'import-edges.json') };
}

/** A line-delimited JSON-RPC client for the stdio MCP server. */
function startMcp(projectDir, homeDir, importEdgesFile) {
  const child = spawn(process.execPath, [MCP_BIN, projectDir], {
    cwd: projectDir,
    env: {
      ...process.env,
      HOME: homeDir,
      USERPROFILE: homeDir,
      PARADIGM_PROJECT_DIR: projectDir,
      CLAUDE_PROJECT_DIR: projectDir,
      // The scan is built in the throwaway, whatever the server's root holds.
      PARADIGM_IMPORT_EDGES_FILE: importEdgesFile,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  let stderr = '';
  let nextId = 1;
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('{')) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      const waiter = pending.get(msg.id);
      if (!waiter) continue;
      pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
      else waiter.resolve(msg.result);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  child.on('exit', (code) => {
    for (const [, waiter] of pending) waiter.reject(new Error(`MCP server exited (${code}): ${stderr}`));
    pending.clear();
  });

  const request = (method, params, timeoutMs = 60_000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP ${method} timed out after ${timeoutMs} ms: ${stderr}`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  const notify = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  const stop = () =>
    new Promise((resolve) => {
      child.once('exit', resolve);
      child.stdin.end();
      setTimeout(() => child.kill(), 2000).unref();
    });
  return { request, notify, stop };
}

/** Total characters under every `description` key of the answer. */
function descriptionChars(value) {
  let total = 0;
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (key === 'description') total += v.length;
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, key);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk(value, '');
  return total;
}

const SAFE_RE = /\bsafe\b/i;

/**
 * The strings the tool wrote itself, as opposed to text it relays from a
 * .purpose (descriptions, traps, checks) or from the file system (paths,
 * symbol names). 8.5: reviewScope. 8.4.1: recommendation and
 * suggestedReviewScope. Both: the flow advice and the fallback's notes.
 */
function toolWording(parsed) {
  if (!parsed || typeof parsed !== 'object') return [];
  const out = [];
  const take = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(take);
  };
  take(parsed.reviewScope);
  take(parsed.recommendation);
  take(parsed.suggestedReviewScope);
  take(parsed.note);
  take(parsed.suggestion);
  take(parsed.error);
  const flows = parsed.affectedFlows;
  if (flows && typeof flows === 'object') {
    take(flows.validationSuggestion);
    if (Array.isArray(flows.affectedFlows)) for (const f of flows.affectedFlows) take(f?.reason);
  }
  return out;
}

/**
 * Whether the answer's recorded edges are the real root's. An 8.5 answer
 * marks each dependent recorded, import or both and caps the list, so the
 * recorded ones shown must all be real and, when the list was not cut, be all
 * of them. An 8.4.1 answer has recorded edges only: the count must match.
 * Derived edges and the description (off by default in 8.5) are not compared.
 */
function recordedEdgesMatch(parsed, live) {
  if (!parsed?.summary || !live) return false;
  const expected = new Set(live.referencedBy ?? []);
  const direct = Array.isArray(parsed.analysis?.directlyAffected) ? parsed.analysis.directlyAffected : [];
  const marked = direct.some((d) => d && typeof d === 'object' && typeof d.via === 'string');
  if (!marked && parsed.edgeStatus === undefined) return parsed.summary.directCount === expected.size;
  const shown = direct.filter((d) => d?.via === 'recorded' || d?.via === 'both').map((d) => d.symbol);
  if (!shown.every((sym) => expected.has(sym))) return false;
  const cut = direct.length < (parsed.summary.directCount ?? direct.length);
  return cut ? shown.length <= expected.size : shown.length === expected.size;
}

async function measureRipple() {
  let { step, picked } = fixedSample(components, opts.sample);
  let sampleFrom = null;
  if (opts.sampleFrom) {
    const earlier = JSON.parse(fs.readFileSync(path.resolve(opts.sampleFrom), 'utf8')).m1.rows.map((r) => r.symbol);
    picked = earlier.map((sym) => index.bySymbol.get(sym)).filter(Boolean);
    step = null;
    sampleFrom = { file: path.resolve(opts.sampleFrom), symbols: earlier.length, stillPresent: picked.length };
  }
  const { mirror, project, home, copied, copiedSource, importEdgesFile } = makeMirror();
  say(
    `[ledger-baseline] M1: ${picked.length} of ${components.length} components (${step ? `every ${step}` : 'from an earlier result'}), ` +
      `${copied} ledger files and ${copiedSource} scanned source and config files mirrored`,
  );
  const mcp = startMcp(project, home, importEdgesFile);
  const rows = [];
  let serverInfo = null;
  try {
    const init = await mcp.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'ledger-baseline', version: '1' },
    });
    serverInfo = init?.serverInfo ?? null;
    mcp.notify('notifications/initialized', {});
    for (const entry of picked) {
      const result = await mcp.request('tools/call', {
        name: 'paradigm_ripple',
        arguments: { symbol: entry.symbol },
      });
      const text = (result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // measured as text only
      }
      const descChars = parsed ? descriptionChars(parsed) : 0;
      const wording = toolWording(parsed);
      const live = index.bySymbol.get(entry.symbol);
      rows.push({
        symbol: entry.symbol,
        chars: text.length,
        tokens: Math.round(text.length / 4),
        descriptionChars: descChars,
        descriptionShare: text.length ? round(descChars / text.length) : 0,
        ownDescriptionChars: typeof parsed?.description === 'string' ? parsed.description.length : 0,
        directCount: parsed?.summary?.directCount ?? null,
        indirectCount: parsed?.summary?.indirectCount ?? null,
        dependentsZero: parsed?.summary ? parsed.summary.totalAffected === 0 : null,
        impact: parsed?.impact ?? null,
        // 8.5 fields; null on an answer that predates them.
        edgeStatus: parsed?.edgeStatus ?? null,
        edgeReason: parsed?.edgeReason ?? null,
        importers: parsed?.analysis?.importers?.count ?? null,
        traps: Array.isArray(parsed?.traps) ? parsed.traps.length : null,
        checks: Array.isArray(parsed?.checks) ? parsed.checks.length : null,
        safe: SAFE_RE.test(text),
        // Tested on the tool's own strings only; `toolWordingStrings` 0 means there was nothing to test.
        toolWordingStrings: wording.length,
        safeInToolWording: wording.some((w) => SAFE_RE.test(w)),
        notIndexed: parsed?.status === 'not-indexed' || Boolean(parsed?.error),
        // The mirror must give the recorded edges the real root would.
        matchesRealRoot: recordedEdgesMatch(parsed, live),
      });
    }
  } finally {
    await mcp.stop();
    fs.rmSync(mirror, { recursive: true, force: true });
  }

  const chars = rows.map((r) => r.chars);
  return {
    method:
      'paradigm_ripple (detailed, default depth) over stdio from the measured package\'s dist/mcp.js, served from a throwaway copy of the ledger files and the TS/JS sources',
    mirror: { ledgerFiles: copied, sourceAndConfigFiles: copiedSource },
    population: components.length,
    sampleSize: rows.length,
    step,
    sampleFrom,
    serverInfo,
    chars: { median: median(chars), p90: round(quantile(chars, 0.9), 0), min: Math.min(...chars), max: Math.max(...chars) },
    tokens: { median: round(median(chars) / 4, 0), p90: round(quantile(chars, 0.9) / 4, 0) },
    descriptionShare: {
      median: round(median(rows.map((r) => r.descriptionShare))),
      p90: round(quantile(rows.map((r) => r.descriptionShare), 0.9)),
      ofAllChars: share(rows.reduce((s, r) => s + r.descriptionChars, 0), chars.reduce((s, c) => s + c, 0)),
    },
    dependentsZero: { count: rows.filter((r) => r.dependentsZero).length, share: share(rows.filter((r) => r.dependentsZero).length, rows.length) },
    safe: { count: rows.filter((r) => r.safe).length, share: share(rows.filter((r) => r.safe).length, rows.length) },
    safeInToolWording: {
      count: rows.filter((r) => r.safeInToolWording).length,
      answersWithToolWording: rows.filter((r) => r.toolWordingStrings > 0).length,
    },
    edgeStatus: countBy(rows.map((r) => r.edgeStatus ?? 'not-reported')),
    edgeReason: countBy(rows.filter((r) => r.edgeReason).map((r) => r.edgeReason)),
    impact: countBy(rows.map((r) => r.impact ?? 'not-reported')),
    importers: { median: median(rows.filter((r) => r.importers !== null).map((r) => r.importers)) },
    safeAndDependentsZero: { count: rows.filter((r) => r.safe && r.dependentsZero).length },
    notIndexed: rows.filter((r) => r.notIndexed).length,
    mirrorMismatches: rows.filter((r) => !r.matchesRealRoot).map((r) => r.symbol),
    rows,
  };
}

// ── M2: did the ledger name the files ────────────────────────────────────────

const OWNER_KEYS = ['path', 'paths', 'file', 'files', 'anchors']; // coverage.ts PATH_KEYS without tests/source

/** Strip ./, :line anchors, #section anchors and glob tails (coverage.ts normalizeDeclaredPath). */
function normalizeDeclared(raw) {
  let p = String(raw).trim().replace(/\\/g, '/');
  p = p.replace(/:\d+(-\d+)?$/, '').replace(/#.*$/, '').replace(/^\.\//, '');
  const segs = p.split('/');
  const globAt = segs.findIndex((s) => /[*?{[]/.test(s));
  if (globAt >= 0) segs.length = globAt;
  return segs.join('/').replace(/\/+$/, '');
}

function declaredStrings(entry) {
  const out = [];
  const take = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(take);
    else if (v && typeof v === 'object') {
      if (typeof v.file === 'string') out.push(v.file);
      else if (typeof v.path === 'string') out.push(v.path);
    }
  };
  const data = entry.data && typeof entry.data === 'object' ? entry.data : {};
  for (const key of OWNER_KEYS) take(data[key]);
  take(entry.anchors);
  return out;
}

let declaredTotal = 0;
let declaredMissing = 0;
let declaredFoundByAncestor = 0;

/** The directories from `dir` up to the root, nearest first. */
function ancestorsOf(dir) {
  const out = [];
  let d = dir;
  while (d === ROOT || d.startsWith(ROOT + path.sep)) {
    out.push(d);
    if (d === ROOT) break;
    d = path.dirname(d);
  }
  return out;
}

/** Declared paths of one symbol, root-relative, each marked file or directory. */
function resolveDeclared(entry) {
  const purposeDir = entry.filePath ? path.dirname(path.isAbsolute(entry.filePath) ? entry.filePath : path.join(ROOT, entry.filePath)) : ROOT;
  const seen = new Map();
  for (const raw of declaredStrings(entry)) {
    const norm = normalizeDeclared(raw);
    if (!norm || path.isAbsolute(norm)) continue;
    declaredTotal++;
    const probe = (bases) => {
      for (const base of bases) {
        const abs = path.resolve(base, norm);
        if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) continue;
        if (fs.existsSync(abs)) return { path: rel(abs), dir: fs.statSync(abs).isDirectory() };
      }
      return null;
    };
    let found = probe([purposeDir, ROOT]);
    if (!found) {
      // Counted either way, so the spec's rule shows what it would miss.
      const viaAncestor = probe(ancestorsOf(purposeDir));
      if (viaAncestor) declaredFoundByAncestor++;
      if (opts.pathBases === 'ancestors') found = viaAncestor;
    }
    if (!found) {
      declaredMissing++;
      continue;
    }
    if (found.path === '') continue; // the root itself names nothing
    seen.set(found.path, found);
  }
  return [...seen.values()];
}

function measureRecall() {
  const declaredBySymbol = new Map();
  for (const e of allSymbols) declaredBySymbol.set(e.symbol, resolveDeclared(e));
  const componentPaths = [];
  for (const c of components) for (const d of declaredBySymbol.get(c.symbol) ?? []) componentPaths.push({ symbol: c.symbol, ...d });

  const covers = (d, file) => (d.dir ? file.startsWith(`${d.path}/`) : file === d.path);

  /** Explicit owners: the components whose longest declared path covers the file. */
  const ownerCache = new Map();
  const ownersOf = (file) => {
    if (ownerCache.has(file)) return ownerCache.get(file);
    let best = -1;
    let owners = [];
    for (const cp of componentPaths) {
      if (!covers(cp, file)) continue;
      if (cp.path.length > best) {
        best = cp.path.length;
        owners = [cp.symbol];
      } else if (cp.path.length === best && !owners.includes(cp.symbol)) {
        owners.push(cp.symbol);
      }
    }
    ownerCache.set(file, owners);
    return owners;
  };

  /** Scope owner: the nearest ancestor directory holding a .purpose. */
  const purposeDirs = new Set(
    (aggregation.purposeFiles ?? [])
      .map((p) => (typeof p === 'string' ? p : p?.path ?? p?.filePath))
      .filter(Boolean)
      .map((p) => rel(path.dirname(path.isAbsolute(p) ? p : path.join(ROOT, p)))),
  );
  for (const e of allSymbols) if (e.source === 'purpose' && e.filePath) purposeDirs.add(rel(path.dirname(e.filePath)));
  const scopeOf = (file) => {
    let dir = path.posix.dirname(file);
    for (;;) {
      if (dir === '.') dir = '';
      if (purposeDirs.has(dir)) return dir;
      if (dir === '') return null;
      dir = path.posix.dirname(dir);
    }
  };

  const currentSource = git(['ls-files', '-z']).split('\0').filter(Boolean).map(posix).filter(isSource);

  /** The paths the ledger names from a set of owners: theirs, plus one recorded hop either way. */
  const namedCache = new Map();
  const namedFor = (owners) => {
    const key = owners.join('|');
    if (namedCache.has(key)) return namedCache.get(key);
    const symbols = new Set(owners);
    for (const o of owners) {
      const e = index.bySymbol.get(o);
      for (const s of [...(e?.references ?? []), ...(e?.referencedBy ?? [])]) symbols.add(s);
    }
    const paths = new Map();
    for (const s of symbols) for (const d of declaredBySymbol.get(s) ?? []) paths.set(d.path, d);
    const list = [...paths.values()];
    const named = {
      paths: list,
      neighbours: symbols.size - owners.length,
      size: currentSource.filter((f) => list.some((d) => covers(d, f))).length,
    };
    namedCache.set(key, named);
    return named;
  };
  // ── The derived arm: import edges, through the product's own functions ──
  // Scanned in memory from the real root's file list; nothing is written.
  let derived = null;
  if (typeof core.scanImportEdges === 'function' && typeof core.buildFileOwnership === 'function' && typeof core.buildImportGraph === 'function') {
    const files = projectFiles();
    const scan = core.scanImportEdges(ROOT, files, null).data;
    const ownership = core.buildFileOwnership(ROOT, aggregation.symbols, aggregation.purposeFiles ?? [], files);
    derived = { scan, graph: core.buildImportGraph(scan, ownership) };
  }
  const sourceSet = new Set(currentSource);
  /** Source files a set of owners names once import edges count: the recorded set, plus the files of components one import edge away. */
  const derivedOwnerCache = new Map();
  const derivedNamedFor = (owners) => {
    const key = owners.join('|');
    if (derivedOwnerCache.has(key)) return derivedOwnerCache.get(key);
    const recorded = owners.length ? namedFor(owners) : { paths: [] };
    const neighbours = new Set();
    for (const o of owners) {
      for (const s of [...derived.graph.dependentsOf(o), ...derived.graph.dependenciesOf(o)]) {
        // A scope is a folder, not a unit of change: the product's walk stops at one too.
        if (!s.startsWith('scope:') && !owners.includes(s)) neighbours.add(s);
      }
    }
    const paths = new Map(recorded.paths.map((d) => [d.path, d]));
    for (const s of neighbours) for (const d of declaredBySymbol.get(s) ?? []) paths.set(d.path, d);
    const list = [...paths.values()];
    const named = { paths: list, files: new Set(currentSource.filter((f) => list.some((d) => covers(d, f)))) };
    derivedOwnerCache.set(key, named);
    return named;
  };
  /** What the ledger names for one seed with import edges: the owner-level set, its importers and its imports. */
  const derivedFor = (seed, owners, others) => {
    const byOwner = derivedNamedFor(owners);
    const fileLevel = new Set([...derived.graph.importersOf(seed), ...derived.graph.importsOf(seed)]);
    const namedFiles = new Set(byOwner.files);
    for (const f of fileLevel) if (sourceSet.has(f)) namedFiles.add(f);
    namedFiles.delete(seed);
    return {
      hit: others.filter((f) => fileLevel.has(f) || byOwner.paths.some((d) => covers(d, f))).length,
      // For precision: the changed files that are IN the named set (files still tracked; the seed is not in it).
      namedHit: others.filter((f) => namedFiles.has(f)).length,
      size: namedFiles.size,
      importEdges: fileLevel.size,
    };
  };

  const scopeSizeCache = new Map();
  const scopeSize = (scope) => {
    if (!scopeSizeCache.has(scope)) scopeSizeCache.set(scope, currentSource.filter((f) => scopeOf(f) === scope).length);
    return scopeSizeCache.get(scope);
  };

  // The window: added and modified files of the last N non-merge commits.
  const raw = git(['log', '--no-merges', `-n`, String(opts.commits), '--no-renames', '--diff-filter=AM', '--name-only', '-z', '--pretty=format:%x01%H']);
  const commits = [];
  for (const block of raw.split('\x01').slice(1)) {
    const parts = block.split('\0').map((s) => s.replace(/^\n+/, '')).filter(Boolean);
    const hash = parts.shift()?.trim();
    if (!hash) continue;
    // With -z the hash line and the first path share a field, split on the newline.
    const [h, ...firstPath] = hash.split('\n');
    const files = [...firstPath, ...parts].map((f) => posix(f.trim())).filter(Boolean);
    commits.push({ hash: h, files });
  }

  const currentSet = new Set(currentSource);
  let changedSourceFiles = 0;
  let changedSourceFilesGone = 0;
  for (const commit of commits) {
    for (const f of new Set(commit.files.filter(isSource))) {
      changedSourceFiles++;
      if (!currentSet.has(f)) changedSourceFilesGone++;
    }
  }

  /** One pass over the window. `keep` chooses which changed files count. */
  const pass = (keep, withCommits) => {
  const seeds = [];
  const perCommit = [];
  let eligible = 0;
  for (const commit of commits) {
    const source = [...new Set(commit.files.filter(isSource))].filter(keep);
    if (source.length < 2) continue;
    eligible++;
    const commitRecalls = [];
    const commitScopeRecalls = [];
    for (const seed of source) {
      const others = source.filter((f) => f !== seed);
      const owners = ownersOf(seed);
      const scope = scopeOf(seed);
      const named = owners.length ? namedFor(owners) : { paths: [], neighbours: 0, size: 0 };
      const hit = others.filter((f) => named.paths.some((d) => covers(d, f))).length;
      // Variant: a file with no explicit owner falls back to its scope's files.
      const scopeHit = owners.length ? hit : scope === null ? 0 : others.filter((f) => scopeOf(f) === scope).length;
      const withImports = derived ? derivedFor(seed, owners, others) : null;
      // Precision: of the files named (the sets whose sizes are reported below, which hold tracked files only and
      // never the seed), the share that changed in this commit. Null when the set is empty: nothing was named.
      const namedSize = Math.max(0, named.size - (named.paths.some((d) => covers(d, seed)) && currentSet.has(seed) ? 1 : 0));
      const namedSizeWithScope = owners.length
        ? Math.max(0, named.size - 1)
        : scope === null
          ? 0
          : Math.max(0, scopeSize(scope) - (currentSet.has(seed) ? 1 : 0));
      const tracked = others.filter((f) => currentSet.has(f));
      const namedHit = tracked.filter((f) => named.paths.some((d) => covers(d, f))).length;
      const scopeNamedHit = owners.length ? namedHit : scope === null ? 0 : tracked.filter((f) => scopeOf(f) === scope).length;
      const ratio = (hits, size) => (size > 0 ? Math.min(1, hits / size) : null);
      const row = {
        owned: owners.length > 0,
        scoped: scope !== null,
        recallDerived: withImports ? withImports.hit / others.length : null,
        namedSizeDerived: withImports ? withImports.size : null,
        importEdges: withImports ? withImports.importEdges : null,
        recall: hit / others.length,
        recallWithScope: scopeHit / others.length,
        precision: ratio(namedHit, namedSize),
        precisionDerived: withImports ? ratio(withImports.namedHit, withImports.size) : null,
        precisionWithScope: ratio(scopeNamedHit, namedSizeWithScope),
        // The seed itself is not counted in the named set.
        namedSize,
        namedSizeWithScope,
        neighbours: named.neighbours,
        file: seed,
      };
      seeds.push(row);
      commitRecalls.push(row.recall);
      commitScopeRecalls.push(row.recallWithScope);
    }
    perCommit.push({
      hash: commit.hash.slice(0, 9),
      sourceFiles: source.length,
      meanRecall: round(commitRecalls.reduce((s, r) => s + r, 0) / commitRecalls.length),
      meanRecallWithScope: round(commitScopeRecalls.reduce((s, r) => s + r, 0) / commitScopeRecalls.length),
    });
  }

  const distinct = new Map();
  for (const s of seeds) distinct.set(s.file, s);
  const distinctRows = [...distinct.values()];
  const summarize = (recallKey, sizeKey, precisionKey) => {
    // Precision is defined only where something was named.
    const precisions = seeds.map((s) => s[precisionKey]).filter((v) => v !== null);
    return {
      medianRecall: round(median(seeds.map((s) => s[recallKey]))),
      meanRecall: round(seeds.reduce((sum, s) => sum + s[recallKey], 0) / (seeds.length || 1)),
      p90Recall: round(quantile(seeds.map((s) => s[recallKey]), 0.9)),
      seedsWithRecallZero: share(seeds.filter((s) => s[recallKey] === 0).length, seeds.length),
      medianPrecision: precisions.length ? round(median(precisions)) : null,
      meanPrecision: precisions.length ? round(precisions.reduce((sum, v) => sum + v, 0) / precisions.length) : null,
      p90Precision: precisions.length ? round(quantile(precisions, 0.9)) : null,
      seedsNamingNothing: share(seeds.length - precisions.length, seeds.length),
      medianNamedSetSize: median(seeds.map((s) => s[sizeKey])),
      p90NamedSetSize: round(quantile(seeds.map((s) => s[sizeKey]), 0.9), 0),
    };
  };

  return {
    window: { commitsRead: commits.length, commitsWithTwoOrMoreSourceFiles: eligible, seeds: seeds.length, distinctSeedFiles: distinctRows.length },
    recorded: summarize('recall', 'namedSize', 'precision'),
    // Recorded edges plus import edges, over the same seeds. Null when the measured premise-core has no import scan.
    recordedPlusDerived: derived
      ? {
          ...summarize('recallDerived', 'namedSizeDerived', 'precisionDerived'),
          seedsWithAnImportEdge: share(seeds.filter((s) => s.importEdges > 0).length, seeds.length),
          seedsNamedOnlyByImports: share(seeds.filter((s) => s.recall === 0 && s.recallDerived > 0).length, seeds.length),
        }
      : null,
    recordedWithScopeFallback: summarize('recallWithScope', 'namedSizeWithScope', 'precisionWithScope'),
    noOwner: {
      seedsWithNoExplicitOwner: share(seeds.filter((s) => !s.owned).length, seeds.length),
      seedsWithNoOwnerOfAnyKind: share(seeds.filter((s) => !s.owned && !s.scoped).length, seeds.length),
      distinctFilesWithNoExplicitOwner: share(distinctRows.filter((s) => !s.owned).length, distinctRows.length),
      distinctFilesWithNoOwnerOfAnyKind: share(distinctRows.filter((s) => !s.owned && !s.scoped).length, distinctRows.length),
    },
    perCommit: {
      medianOfCommitMeanRecall: round(median(perCommit.map((c) => c.meanRecall))),
      medianOfCommitMeanRecallWithScope: round(median(perCommit.map((c) => c.meanRecallWithScope))),
      medianSourceFilesPerCommit: median(perCommit.map((c) => c.sourceFiles)),
      maxSourceFilesPerCommit: perCommit.length ? Math.max(...perCommit.map((c) => c.sourceFiles)) : 0,
    },
    ...(withCommits ? { commits: perCommit } : {}),
  };
  };

  // Primary: only files still tracked at HEAD. Today's ledger cannot name a
  // file that has since been deleted or moved out of the repository.
  const present = pass((f) => currentSet.has(f), true);
  const everything = pass(() => true, false);
  const { commits: commitRows, ...presentSummary } = present;

  return {
    method:
      'Today\'s ledger against past commits. Owner = component whose path/paths/file/files/anchors names the file or a directory containing it (longest match). Recorded named set = files named by the owner and by symbols one recorded edge away (references and referencedBy). Recorded plus derived adds the files that import the seed, the files it imports, and the files named by components one import edge from its owner (premise-core scanImportEdges, buildFileOwnership, buildImportGraph); folders (scope:<dir>) are not expanded. Precision = of the tracked files an arm names for a seed (the seed left out), the share that changed in the same commit; it is taken over the seeds whose named set is not empty, and seedsNamingNothing is the share left out.',
    derived: derived
      ? {
          available: true,
          scannedFiles: derived.scan.stats.files,
          resolvedImports: derived.scan.stats.resolved,
          unresolvedImports: derived.scan.stats.unresolved,
          scanMs: derived.scan.stats.ms,
        }
      : { available: false, reason: 'the measured premise-core has no import scan (before 8.5.0)' },
    scope: 'Primary figures count only changed source files still tracked at HEAD; allChangedFiles repeats the run with files that have since left the repository.',
    sourceFilesTrackedNow: currentSource.length,
    changedSourceFilesInWindow: changedSourceFiles,
    changedSourceFilesNoLongerTracked: share(changedSourceFilesGone, changedSourceFiles),
    ...presentSummary,
    noOwnerNote: '"explicit" is a component that names the file; "any" also counts the nearest ancestor .purpose (scope owner).',
    trackedSourceFiles: {
      withNoExplicitOwner: share(currentSource.filter((f) => ownersOf(f).length === 0).length, currentSource.length),
      withNoOwnerOfAnyKind: share(
        currentSource.filter((f) => ownersOf(f).length === 0 && scopeOf(f) === null).length,
        currentSource.length,
      ),
    },
    allChangedFiles: everything,
    ledger: {
      purposeDirs: purposeDirs.size,
      componentsNamingAFile: components.filter((c) => (declaredBySymbol.get(c.symbol) ?? []).length > 0).length,
      components: components.length,
      declaredPaths: declaredTotal,
      pathBases: opts.pathBases,
      declaredPathsNotOnDisk: declaredMissing,
      declaredPathsFoundOnlyFromAnAncestorDirectory: declaredFoundByAncestor,
      symbolsWithARecordedEdge: allSymbols.filter((e) => (e.references?.length ?? 0) + (e.referencedBy?.length ?? 0) > 0).length,
      symbols: allSymbols.length,
    },
    limits: [
      'Today\'s ledger is read against past commits, which flatters the recorded figure.',
      'Deleted files are not counted as changed; renames count as an add.',
      'The import scan is also today\'s: an import added since a commit counts for that commit.',
      'The derived arm names owners by this script\'s path rule (--path-bases) and takes owner-level import edges from the product\'s ownership map; with "spec" the two can differ.',
    ],
    commits: commitRows,
  };
}

// ── Run ──────────────────────────────────────────────────────────────────────

const m1 = await measureRipple();
say(
  `[ledger-baseline] M1 chars median ${m1.chars.median} p90 ${m1.chars.p90} (tokens ${m1.tokens.median} / ${m1.tokens.p90}); ` +
    `description share median ${m1.descriptionShare.median}; dependents 0: ${m1.dependentsZero.count}/${m1.sampleSize}; ` +
    `"safe": ${m1.safe.count}/${m1.sampleSize} (in the tool's own wording: ${m1.safeInToolWording.count} of ${m1.safeInToolWording.answersWithToolWording} answers that have any); ` +
    `edges ${JSON.stringify(m1.edgeStatus)}; impact ${JSON.stringify(m1.impact)}; mirror mismatches ${m1.mirrorMismatches.length}`,
);

let m2;
try {
  m2 = measureRecall();
  say(
    `[ledger-baseline] M2 ${m2.window.seeds} seeds in ${m2.window.commitsWithTwoOrMoreSourceFiles} commits; ` +
      `median recall ${m2.recorded.medianRecall} (mean ${m2.recorded.meanRecall}); recall 0: ${m2.recorded.seedsWithRecallZero}; ` +
      `no explicit owner: ${m2.noOwner.seedsWithNoExplicitOwner}; median named set ${m2.recorded.medianNamedSetSize}; ` +
      `with scope fallback: median recall ${m2.recordedWithScopeFallback.medianRecall}, median set ${m2.recordedWithScopeFallback.medianNamedSetSize}`,
  );
  const arm = (name, a) =>
    `${name}: recall median ${a.medianRecall} mean ${a.meanRecall} p90 ${a.p90Recall}, recall 0 ${a.seedsWithRecallZero}; ` +
    `precision median ${a.medianPrecision} mean ${a.meanPrecision} p90 ${a.p90Precision} (names nothing: ${a.seedsNamingNothing}); median named set ${a.medianNamedSetSize}`;
  say(
    `[ledger-baseline] M2 arms. ${arm('recorded', m2.recorded)}. ` +
      (m2.recordedPlusDerived ? `${arm('recorded+derived', m2.recordedPlusDerived)}.` : 'recorded+derived: not available on this premise-core.'),
  );
} catch (err) {
  m2 = { error: `M2 not run: ${err.message}` };
  say(`[ledger-baseline] ${m2.error}`);
}

let head = null;
let branch = null;
let dirtyLedgerFiles = null;
try {
  head = git(['rev-parse', 'HEAD']).trim();
  branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  // Uncommitted .purpose or portal.yaml edits mean this is not HEAD's ledger.
  dirtyLedgerFiles = git(['status', '--porcelain', '--', '*.purpose', '*portal.yaml']).split('\n').filter(Boolean).length;
} catch {
  // not a git repository
}

const result = {
  script: 'packages/paradigm/scripts/ledger-baseline.mjs',
  label: LABEL,
  generatedAt: new Date().toISOString(),
  root: ROOT,
  project: path.basename(ROOT),
  git: { head, branch, dirtyLedgerFiles },
  paradigm: { version: CLI_VERSION, package: CLI_PKG, premiseCore: corePkg.version ?? null },
  ledger: { symbols: allSymbols.length, components: components.length, aggregateMs },
  m1,
  m2,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, `${JSON.stringify(result, null, 2)}\n`);
say(`[ledger-baseline] wrote ${OUT_FILE}`);
