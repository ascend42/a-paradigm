#!/usr/bin/env node
/**
 * #audit-shipped: zero known vulnerabilities in what paradigm ships, including code its dist inlines, which npm audit
 * can't see. 8.2.5 shipped glob 14.0.3 plus its minimatch inlined into dist (tsup noExternal on @a-company packages,
 * which import glob), and glob's own package root is a prebuilt bundle carrying a frozen minimatch 11.0.5; the root
 * lock audited clean of neither.
 *
 *   --root       (a) `npm audit --omit=dev` must report 0 on the root package-lock.json and on platform-ui's own lock
 *                    (AUDITED_LOCKS: platform-ui is not a workspace, and its dist ships inside paradigm).
 *   --dist       (c) paradigm's and sentinel's tsup inline records (.bundle-inputs/, scripts/record-bundle-inputs.mjs,
 *                    from esbuild's metafile) must show no input under node_modules/ in any output. As a second check,
 *                    packages/paradigm/dist and packages/sentinel/dist must not inline a third-party package that
 *                    should be external (BUNDLE_SIGNATURES), nor import a prebuilt-bundle entry (FORBIDDEN_IMPORTS).
 *                    paradigm's dist/mcp-bundle inlines everything by design (the kernel stages it as one file): its
 *                    dist/mcp-bundle.packages.json must name exactly the versions the audited root lock resolves.
 *   --installed  (b) pack paradigm and warpline from the workspace (paradigm's exact pins on packages this repo does
 *                    not build install from npm, with their darwin-arm64 optional dependencies; the
 *                    premise/purpose/portal-core chain from npm when that version is published, else packed), install
 *                    them into an empty temp folder, `npm audit --omit=dev` there, and scan every installed @a-company
 *                    dist as in (c): what a user's `npm install` really gets.
 *
 * No flag runs --root and --dist (CI, paradigm-ci.yml audit-shipped job). scripts/release.mjs runs --root --dist
 * --installed before `changeset publish`; audit-shipped-weekly.yml runs --root on main every week. Node >= 20, node: built-ins only. Pure parts are tested in
 * packages/paradigm/tests/audit-shipped.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLE_INPUTS_DIR as BUNDLE_INPUTS_DIR_NAME } from './record-bundle-inputs.mjs';
import { LOOP_CHECKS_MANIFEST, verifyLoopChecks } from '../packages/paradigm/scripts/loop-checks-manifest.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Built dirs of the published packages that bundle @a-company code. */
export const SCANNED_DISTS = Object.freeze(['packages/paradigm/dist', 'packages/sentinel/dist']);
/** Their tsup inline records (scripts/record-bundle-inputs.mjs), one dir per package. */
export const BUNDLE_INPUT_DIRS = Object.freeze(['packages/paradigm/.bundle-inputs', 'packages/sentinel/.bundle-inputs']);
/**
 * Vite apps whose dist is copied into a scanned dist: `shipped` (repo-relative) holds a copy of `<app>/dist`, and
 * `<app>/.bundle-inputs/vite.json` (recordViteInputs) names what Rollup inlined into each chunk. Inlining is their
 * design, so each inlined package must be a runtime (non-dev) lock entry at that version: (a) audits it.
 */
export const VENDORED_VITE = Object.freeze([{ shipped: 'packages/paradigm/dist/sentinel-ui', app: 'packages/sentinel/ui' }]);
/**
 * Lockfiles whose runtime tree ships: the root, and platform-ui's own (not a workspace: Vite inlines its react,
 * @xyflow, @craftjs and zustand into platform-ui/dist, which paradigm's tarball carries).
 */
export const AUDITED_LOCKS = Object.freeze(['.', 'packages/paradigm/platform-ui']);
/** Inlined by design; checked through its recorded package list instead. */
export const VENDORED_BUNDLE_DIR = 'packages/paradigm/dist/mcp-bundle';
export const VENDORED_BUNDLE_PACKAGES = 'packages/paradigm/dist/mcp-bundle.packages.json';
/** The Gnomon built-in checker (#loop-checks-bundle): inlined by design, checked against its own manifest. */
export const VENDORED_CHECKER_DIR = 'packages/paradigm/dist/loop-checks';

/** Strings that survive minification and only exist inside the named package's own code. */
export const BUNDLE_SIGNATURES = Object.freeze([
  { pkg: 'minimatch', re: /Symbol\(\s*["'`]globstar \*\*["'`]\s*\)/ },
  { pkg: 'path-scurry (glob)', re: /PathScurry setAsCwd|PathScurryBase ctor/ },
]);

/** Package entry points that are prebuilt bundles with frozen dependencies; import the raw entry instead. */
export const FORBIDDEN_IMPORTS = Object.freeze([{ specifier: 'glob', use: 'glob/raw' }]);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** The packages whose signature appears in `text`. */
export function bundledSignatures(text, signatures = BUNDLE_SIGNATURES) {
  return signatures.filter((s) => s.re.test(text)).map((s) => s.pkg);
}

/** Forbidden bare specifiers imported (static, dynamic or require) by `text`. */
export function forbiddenImports(text, forbidden = FORBIDDEN_IMPORTS) {
  return forbidden.filter(({ specifier }) => {
    const q = `["'\`]${escapeRe(specifier)}["'\`]`;
    return new RegExp(`(?:\\bfrom\\s*${q}|\\bimport\\s*\\(\\s*${q}\\s*\\)|(?<![\\w$])(?:__)?require\\s*\\(\\s*${q}\\s*\\)|\\bimport\\s*${q})`).test(text);
  });
}

/** Problems for one built file (`rel` names it in the message). */
export function fileProblems(rel, text) {
  return [
    ...bundledSignatures(text).map((pkg) => `${rel}: inlines ${pkg}; keep it external in tsup.config.ts and declare it as a dependency`),
    ...forbiddenImports(text).map(({ specifier, use }) => `${rel}: imports '${specifier}', a prebuilt bundle npm audit can't see into; import '${use}'`),
  ];
}

/** The vulnerability counts in `npm audit --json` output. */
export function auditCounts(json) {
  const v = (typeof json === 'string' ? JSON.parse(json) : json)?.metadata?.vulnerabilities;
  if (!v || typeof v.total !== 'number') throw new Error('npm audit --json gave no metadata.vulnerabilities');
  return v;
}

export function auditProblems(label, json) {
  const v = auditCounts(json);
  if (v.total === 0) return [];
  const parts = ['critical', 'high', 'moderate', 'low', 'info'].filter((k) => v[k]).map((k) => `${v[k]} ${k}`);
  return [`${label}: npm audit --omit=dev reports ${v.total} (${parts.join(', ')})`];
}

/**
 * The vendored MCP bundle: every inlined node_modules package must be the version the root lock resolves at the same
 * key (the lock (a) audits), and glob only through glob/raw (its own minimatch and path-scurry inlined beside it).
 */
export function vendoredBundleProblems(recorded, lock) {
  const problems = [];
  const pkgs = recorded?.packages;
  if (!Array.isArray(pkgs) || pkgs.length === 0) return [`${VENDORED_BUNDLE_PACKAGES}: no packages recorded (rebuild with build:mcp-bundle)`];
  for (const p of pkgs) {
    const entry = lock?.packages?.[p.lockKey];
    if (entry?.version !== p.version) problems.push(`${VENDORED_BUNDLE_DIR} inlines ${p.name}@${p.version} from ${p.lockKey}, but package-lock.json has ${entry?.version ?? 'no entry'}: rebuild from npm ci`);
    // --omit=dev never audits a dev-only entry, so inlining one ships code (a) never checked
    else if (entry.dev === true) problems.push(`${VENDORED_BUNDLE_DIR} inlines ${p.name}@${p.version}, a dev-only lock entry that npm audit --omit=dev never checks: make it a runtime dependency of the package that imports it`);
  }
  const names = new Set(pkgs.map((p) => p.name));
  if (names.has('glob') && !(names.has('minimatch') && names.has('path-scurry'))) {
    problems.push(`${VENDORED_BUNDLE_DIR} inlines glob without its minimatch/path-scurry from node_modules: it bundled glob's prebuilt root, import 'glob/raw'`);
  }
  return problems;
}

/**
 * The vendored loop checker: every file matches its manifest (no link, no extra file), and every inlined package is the
 * version the root lock resolves at the manifest's lockKey (a workspace link is audited with its own package).
 */
export function vendoredCheckerProblems(manifest, lock) {
  const problems = [];
  const pkgs = manifest?.packages;
  if (!Array.isArray(pkgs) || pkgs.length === 0) return [`${VENDORED_CHECKER_DIR}/${LOOP_CHECKS_MANIFEST}: no packages recorded (rebuild with build:loop-checks)`];
  for (const p of pkgs) {
    if (!p.lockKey) {
      problems.push(`${VENDORED_CHECKER_DIR} inlines ${p.name}@${p.version} from outside the lock: rebuild from npm ci`);
      continue;
    }
    const entry = lock?.packages?.[p.lockKey];
    if (entry?.link === true) continue;
    if (entry?.version !== p.version) problems.push(`${VENDORED_CHECKER_DIR} inlines ${p.name}@${p.version} from ${p.lockKey}, but package-lock.json has ${entry?.version ?? 'no entry'}: rebuild from npm ci`);
    else if (entry.dev === true) problems.push(`${VENDORED_CHECKER_DIR} inlines ${p.name}@${p.version}, a dev-only lock entry that npm audit --omit=dev never checks`);
  }
  const names = new Set(pkgs.map((p) => p.name));
  if (names.has('glob') && !(names.has('minimatch') && names.has('path-scurry'))) {
    problems.push(`${VENDORED_CHECKER_DIR} inlines glob without its minimatch/path-scurry from node_modules: it bundled glob's prebuilt root, import 'glob/raw'`);
  }
  return problems;
}

function walk(dir, skip, out = []) {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (skip.has(abs)) continue;
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, skip, out);
    else if (/\.(?:c|m)?js$/.test(name)) out.push(abs);
  }
  return out;
}

/** True for a metafile input path that lives in an installed package (any depth, either separator). */
export const isNodeModulesInput = (input) => /(?:^|[\\/])node_modules[\\/]/.test(input);

/** Problems in one inline record: every output that inlines a node_modules path, naming its packages. */
export function bundleInputProblems(label, record) {
  const outputs = record?.outputs;
  if (!outputs || typeof outputs !== 'object' || Object.keys(outputs).length === 0) return [`${label}: no outputs recorded (rebuild)`];
  const problems = [];
  for (const [out, inputs] of Object.entries(outputs)) {
    const pkgs = [...new Set((inputs ?? []).filter(isNodeModulesInput).map((i) => /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)(?![\s\S]*node_modules[\\/])/.exec(i)?.[1] ?? i))];
    if (pkgs.length) problems.push(`${label}: ${out} inlines ${pkgs.join(', ')} from node_modules; keep it external in tsup.config.ts and declare it as a dependency`);
  }
  return problems;
}

/**
 * Every built .js (repo-relative) that no record names as an output: a config without recordBundleInputs, a record
 * left from an older build (chunk names change), or one never written. `recorded` holds repo-relative output keys.
 */
export function unrecordedOutputs(builtJs, recorded) {
  return builtJs.filter((f) => !recorded.has(f)).map((f) => `${f}: not an output in any inline record (a stale record, or a build config without recordBundleInputs): rebuild`);
}

/**
 * A vendored Vite bundle's inlined packages ([{name, version, lockKey}]): each must be in the lock at that version
 * and not dev-only (`npm audit --omit=dev` never checks a dev entry).
 */
export function vendoredLockProblems(label, packages, lock) {
  const problems = [];
  for (const p of packages) {
    const entry = lock?.packages?.[p.lockKey];
    if (entry?.version !== p.version) problems.push(`${label} inlines ${p.name}@${p.version} from ${p.lockKey}, but package-lock.json has ${entry?.version ?? 'no entry'}: rebuild from npm ci`);
    else if (entry.dev === true) problems.push(`${label} inlines ${p.name}@${p.version}, a dev-only lock entry npm audit --omit=dev never checks: make it a dependency of the app`);
  }
  return problems;
}

/** The node_modules packages among `inputs` (relative to `baseDir`), read from disk: [{name, version, lockKey}]. */
function packagesOf(inputs, baseDir, root) {
  const out = new Map();
  for (const i of inputs.filter(isNodeModulesInput)) {
    const abs = path.resolve(baseDir, i);
    const m = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(abs);
    if (!m || out.has(m[1])) continue;
    const pj = path.join(m[1], 'package.json');
    const { name, version } = existsSync(pj) ? JSON.parse(readFileSync(pj, 'utf8')) : { name: path.basename(m[1]), version: null };
    out.set(m[1], { name, version, lockKey: path.relative(root, m[1]).split(path.sep).join('/') });
  }
  return [...out.values()];
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const posix = (p) => p.split(path.sep).join('/');

/** Every shipped dist: the built package dists and the platform UI build the package carries (9.0.1). */
export const SHIPPED_DIST_DIRS = Object.freeze([...SCANNED_DISTS, 'packages/paradigm/platform-ui/dist']);
/**
 * An absolute home-style path: a real user folder under /Users or /home, or a drive's Users folder (C:\\Users, and
 * Git Bash's /c/Users). A doc string such as "/c/Users/..." has no folder name after Users, so it is not one.
 */
export const HOME_PATH_RE = /(?:\/Users|\/home|\/[a-z]\/Users|[A-Za-z]:[\\/]{1,2}Users)[\\/]{1,2}[A-Za-z0-9][A-Za-z0-9_.-]*[\\/]{1,2}[A-Za-z0-9_.@-]/;
/** Literal strings a vendored dependency carries that look like a home path and are not one (a sandbox stub home). */
export const HOME_PATH_ALLOWED = Object.freeze(['/home/web_user']);
/**
 * A build that embeds a source or home path ships it: a test build left in dist (absolute source paths in a dev
 * output) or a map of the author's machine. Any file under a shipped dist is read; `dirs` are repo-relative.
 */
export function homePathProblems(root = REPO, dirs = SHIPPED_DIST_DIRS) {
  const problems = [];
  for (const d of dirs) {
    const dir = path.join(root, d);
    if (!existsSync(dir)) continue;
    for (const f of walkAll(dir)) {
      let text;
      try { text = readFileSync(f, 'utf8'); } catch { continue; }
      for (const a of HOME_PATH_ALLOWED) text = text.split(a).join('');
      const m = HOME_PATH_RE.exec(text);
      if (m) problems.push(`${posix(path.relative(root, f))}: holds an absolute home-style path (${m[0]}): a shipped file must not name a source or home folder; rebuild from a clean tree`);
    }
  }
  return problems;
}

function walkAll(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkAll(abs, out);
    else out.push(abs);
  }
  return out;
}

/** (c) */
export function distProblems(root = REPO) {
  const problems = [];
  const recorded = new Set();
  for (const d of BUNDLE_INPUT_DIRS) {
    const dir = path.join(root, d);
    const files = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')) : [];
    if (files.length === 0) problems.push(`${d}: no tsup inline records (run npm run build first)`);
    for (const f of files) {
      const record = readJson(path.join(dir, f));
      problems.push(...bundleInputProblems(`${d}/${f}`, record));
      for (const out of Object.keys(record?.outputs ?? {})) recorded.add(path.posix.join(path.posix.dirname(d), out));
    }
  }
  let lock = null;
  for (const v of VENDORED_VITE) {
    const shipped = path.join(root, v.shipped);
    if (!existsSync(shipped)) continue;
    const recFile = path.join(root, v.app, BUNDLE_INPUTS_DIR_NAME, 'vite.json');
    if (!existsSync(recFile)) {
      problems.push(`${v.app}/${BUNDLE_INPUTS_DIR_NAME}/vite.json: missing (rebuild ${v.app})`);
      continue;
    }
    const record = readJson(recFile);
    lock ??= readJson(path.join(root, 'package-lock.json'));
    for (const f of walk(shipped, new Set())) {
      const key = `dist/${posix(path.relative(shipped, f))}`;
      const inputs = record.outputs?.[key];
      if (!inputs) continue; // left unrecorded: the check below names it
      recorded.add(posix(path.relative(root, f)));
      problems.push(...vendoredLockProblems(posix(path.relative(root, f)), packagesOf(inputs, path.join(root, v.app), root), lock));
    }
  }
  const skip = new Set([path.join(root, VENDORED_BUNDLE_DIR), path.join(root, VENDORED_CHECKER_DIR)]);
  const built = SCANNED_DISTS.filter((d) => existsSync(path.join(root, d))).flatMap((d) => walk(path.join(root, d), skip).map((f) => posix(path.relative(root, f))));
  problems.push(...unrecordedOutputs(built, recorded));
  problems.push(...homePathProblems(root));
  for (const d of SCANNED_DISTS) {
    const dir = path.join(root, d);
    if (!existsSync(dir)) {
      problems.push(`${d}: not built (run npm run build first)`);
      continue;
    }
    for (const f of walk(dir, skip)) problems.push(...fileProblems(path.relative(root, f), readFileSync(f, 'utf8')));
  }
  if (existsSync(path.join(root, VENDORED_BUNDLE_DIR))) {
    const file = path.join(root, VENDORED_BUNDLE_PACKAGES);
    if (!existsSync(file)) problems.push(`${VENDORED_BUNDLE_PACKAGES}: missing (rebuild with build:mcp-bundle)`);
    else problems.push(...vendoredBundleProblems(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'))));
  }
  problems.push(...checkerPresenceProblems(root));
  if (existsSync(path.join(root, VENDORED_CHECKER_DIR))) {
    const dir = path.join(root, VENDORED_CHECKER_DIR);
    problems.push(...verifyLoopChecks(dir).problems.map((p) => `${VENDORED_CHECKER_DIR}: ${p}`));
    const file = path.join(dir, LOOP_CHECKS_MANIFEST);
    if (existsSync(file)) problems.push(...vendoredCheckerProblems(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'))));
  }
  return problems;
}

function npm(args, cwd) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function npmAudit(cwd, label) {
  const r = npm(['audit', '--omit=dev', '--json'], cwd);
  try {
    return auditProblems(label, r.stdout);
  } catch (e) {
    return [`${label}: npm audit failed (exit ${r.status}): ${(r.stderr || e.message).trim().slice(0, 400)}`];
  }
}

/** (a) */
export const rootProblems = (root = REPO) => AUDITED_LOCKS.flatMap((d) => npmAudit(path.join(root, d), `${d === '.' ? 'root' : d} package-lock.json`));

export const PACKED_WORKSPACES = Object.freeze(['packages/paradigm', 'packages/warpline']);
/**
 * The @a-company chain warpline loads from node_modules. Each comes from npm when its workspace version is already
 * published (npm never republishes a version, so that copy is what users get), else from the workspace (the release
 * publishes it).
 */
export const CHAIN_WORKSPACES = Object.freeze(['packages/premise/core', 'packages/purpose/core', 'packages/portal/core']);

/** Whether name@version is on npm; a registry error throws (fail closed). */
export function npmHasVersion(name, version) {
  const r = npm(['view', `${name}@${version}`, 'version', '--json'], REPO);
  if (r.status === 0) return r.stdout.trim() !== '';
  if (/E404|404 No match/.test(r.stderr)) return false;
  throw new Error(`npm view ${name}@${version}: ${r.stderr.trim().slice(0, 300)}`);
}

/** Problems in installed @a-company packages' built code (their dists, not the vendored MCP bundle). */
export function installedDistProblems(app) {
  const scope = path.join(app, 'node_modules', '@a-company');
  if (!existsSync(scope)) return [];
  const problems = [];
  for (const name of readdirSync(scope)) {
    const dist = path.join(scope, name, 'dist');
    if (!existsSync(dist)) continue;
    // the built-in checker is inlined by design: it is judged by its own manifest, below, not by the signatures
    const checker = path.join(dist, 'loop-checks');
    for (const f of walk(dist, new Set([path.join(dist, 'mcp-bundle'), checker]))) problems.push(...fileProblems(`installed ${path.relative(app, f)}`, readFileSync(f, 'utf8')));
    if (existsSync(checker)) problems.push(...verifyLoopChecks(checker).problems.map((p) => `installed ${path.relative(app, checker)}: ${p}`));
  }
  return problems;
}

/** A paradigm that is built (packages/paradigm/dist exists) must carry its built-in checker folder (#loop-checks-bundle). */
export function checkerPresenceProblems(root = REPO) {
  if (!existsSync(path.join(root, 'packages', 'paradigm', 'dist'))) return [];
  return existsSync(path.join(root, VENDORED_CHECKER_DIR)) ? [] : [`${VENDORED_CHECKER_DIR}: missing (rebuild with build:loop-checks)`];
}

/** (b) */
export function installedProblems(root = REPO, { hasVersion = npmHasVersion } = {}) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'audit-shipped-'));
  try {
    const tarballs = path.join(tmp, 'tarballs');
    mkdirSync(tarballs);
    const specs = [];
    const pack = (dir) => {
      // --ignore-scripts: the audit reads the manifests and the built dist, as built. The new file in tarballs/, not
      // --json (pack scripts share its stdout).
      const before = new Set(readdirSync(tarballs));
      const r = npm(['pack', '--ignore-scripts', '--pack-destination', tarballs], path.join(root, dir));
      if (r.status !== 0) throw new Error(`npm pack ${dir} failed: ${r.stderr.trim().slice(0, 400)}`);
      const made = readdirSync(tarballs).filter((n) => !before.has(n) && n.endsWith('.tgz'));
      if (made.length !== 1) throw new Error(`npm pack ${dir} made ${made.length} tarballs`);
      specs.push(path.join(tarballs, made[0]));
    };
    for (const w of PACKED_WORKSPACES) pack(w);
    for (const w of CHAIN_WORKSPACES) {
      const { name, version } = JSON.parse(readFileSync(path.join(root, w, 'package.json'), 'utf8'));
      if (hasVersion(name, version)) specs.push(`${name}@${version}`);
      else pack(w);
    }
    const app = path.join(tmp, 'app');
    mkdirSync(app);
    writeFileSync(path.join(app, 'package.json'), `${JSON.stringify({ name: 'audit-shipped-probe', private: true }, null, 2)}\n`);
    // --os/--cpu: install darwin-arm64-only optional dependencies (a pinned dependency's platform package) on any
    // runner, so their trees are audited too
    const r = npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--os=darwin', '--cpu=arm64', ...specs], app);
    if (r.status !== 0) return [`fresh install of the packed tarballs failed: ${r.stderr.trim().slice(0, 600)}`];
    return [
      ...npmAudit(app, `fresh install of ${PACKED_WORKSPACES.map((w) => path.basename(w)).join(', ')} and their dependencies`),
      ...installedDistProblems(app),
    ];
  } catch (e) {
    return [`fresh-install audit: ${e instanceof Error ? e.message : String(e)}`];
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Every reason the shipped packages are not clean; `modes` is a subset of root, dist, installed. */
export function shippedProblems({ root = REPO, modes = ['root', 'dist', 'installed'] } = {}) {
  const run = { root: rootProblems, dist: distProblems, installed: installedProblems };
  return modes.flatMap((m) => run[m](root));
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const flags = process.argv.slice(2);
  const known = { '--root': 'root', '--dist': 'dist', '--installed': 'installed' };
  const bad = flags.filter((f) => !(f in known));
  if (bad.length) {
    process.stderr.write(`audit-shipped: unknown argument ${bad.join(' ')} (use --root, --dist, --installed)\n`);
    process.exit(2);
  }
  const modes = flags.length ? flags.map((f) => known[f]) : ['root', 'dist'];
  const problems = shippedProblems({ modes });
  if (problems.length) {
    process.stderr.write(`audit-shipped: ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}\n`).join('')}`);
    process.exitCode = 1;
  } else process.stdout.write(`audit-shipped: ${modes.join(', ')} clean\n`);
}
