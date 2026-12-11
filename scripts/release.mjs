#!/usr/bin/env node
/**
 * @symbol #release-publish
 *
 * `npm run release` (CI: .github/workflows/release.yml, changesets/action `publish:`). Runs `changeset publish`, but
 * only after a preflight proves that every package it publishes will install for users.
 *
 * Why: a workspace package may depend, at an exact version, on a first-party (@a-company) package this repo does not
 * build or publish (today @a-company/gnomon, published from ascend42/a-gnomon; `npm run gnomon:bump <v>` moves the
 * pin). If that version is not on npm, the published package does not resolve. So the preflight reads every workspace
 * package folder that exists (the root package.json `workspaces`), collects those external first-party pins, and
 * requires each to be an exact version, the same version wherever it is pinned, and ALREADY on npm (the release
 * ORDER: the dependency first, then paradigm). Anything missing, or a registry answer other than found / 404, fails
 * the release before anything is published.
 *
 *   node scripts/release.mjs              preflight, then audit-shipped, then changeset publish (exit code is changesets')
 *   node scripts/release.mjs --check      preflight only
 *
 * Node >= 24 (release.yml runs Node 24 on ubuntu); node: built-ins only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shippedProblems } from './audit-shipped.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The first-party npm scope: a dependency in it that is not a workspace here is an external first-party pin. */
export const FIRST_PARTY_SCOPE = '@a-company/';
/** The dependency fields that reach a user's install (devDependencies never do). */
export const SHIPPED_DEP_FIELDS = Object.freeze(['dependencies', 'optionalDependencies', 'peerDependencies']);
const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const posix = (p) => p.split(path.sep).join('/');

/**
 * The workspace package folders that exist under `root` (repo-relative, posix, sorted): each `workspaces` entry is a
 * folder or `<folder>/<prefix>*` (`<folder>/*` included); `!` entries remove matches. Any other glob form throws (fail
 * closed: a package the preflight cannot see is a package it cannot check).
 */
export function workspaceDirs(root = REPO) {
  const patterns = readJson(path.join(root, 'package.json')).workspaces ?? [];
  const list = Array.isArray(patterns) ? patterns : (patterns.packages ?? []);
  const expand = (pattern) => {
    const p = pattern.replace(/\/+$/, '');
    const slash = p.lastIndexOf('/');
    const base = slash < 0 ? '.' : p.slice(0, slash);
    const last = p.slice(slash + 1);
    const prefix = last.endsWith('*') ? last.slice(0, -1) : null;
    if (/[*?[\]{}!]/.test(base) || /[*?[\]{}!]/.test(prefix ?? last)) throw new Error(`workspaces entry "${pattern}": only <folder> and <folder>/<prefix>* are supported`);
    if (prefix === null) return existsSync(path.join(root, p, 'package.json')) ? [p] : [];
    const abs = path.join(root, base);
    if (!existsSync(abs)) return [];
    return readdirSync(abs, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith(prefix) && existsSync(path.join(abs, d.name, 'package.json')))
      .map((d) => (base === '.' ? d.name : `${base}/${d.name}`));
  };
  const include = new Set(list.filter((p) => !p.startsWith('!')).flatMap(expand));
  for (const p of list.filter((x) => x.startsWith('!'))) for (const d of expand(p.slice(1))) include.delete(d);
  return [...include].map(posix).sort();
}

/**
 * The first-party packages the workspace packages pin but this repo does not build, sorted by name:
 * [{ name, specs: [{ dir, spec }] }]. Private workspaces count too (a private package can be bundled into a public one,
 * as paradigm-mcp is into paradigm).
 */
export function externalPins(root = REPO) {
  const pkgs = workspaceDirs(root).map((dir) => ({ dir, pj: readJson(path.join(root, dir, 'package.json')) }));
  const local = new Set(pkgs.map((p) => p.pj.name));
  const byName = new Map();
  for (const { dir, pj } of pkgs) {
    for (const field of SHIPPED_DEP_FIELDS) {
      for (const [name, spec] of Object.entries(pj[field] ?? {})) {
        if (!name.startsWith(FIRST_PARTY_SCOPE) || local.has(name)) continue;
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push({ dir, spec: String(spec) });
      }
    }
  }
  return [...byName.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, specs]) => ({ name, specs }));
}

/**
 * The pin problems that need no registry: a range instead of an exact version, or two different versions of one
 * package. Pure. Returns { problems, pins: [{ name, version, dirs }] } (pins only for packages without a problem).
 */
export function pinProblems(external) {
  const problems = [];
  const pins = [];
  for (const { name, specs } of external) {
    const loose = specs.filter((s) => !EXACT_SEMVER.test(s.spec));
    for (const s of loose) problems.push(`${s.dir} depends on ${name}@"${s.spec}": a first-party package this repo does not build must be pinned to an exact version`);
    if (loose.length) continue;
    const versions = [...new Set(specs.map((s) => s.spec))];
    if (versions.length > 1) {
      problems.push(`${name} is pinned at different versions (${specs.map((s) => `${s.dir}: ${s.spec}`).join(', ')}): pin one version everywhere`);
      continue;
    }
    pins.push({ name, version: versions[0], dirs: specs.map((s) => s.dir) });
  }
  return { problems, pins };
}

const npmBin = () => (process.platform === 'win32' ? 'npm.cmd' : 'npm');

/**
 * Is `name@version` on the registry? true / false; throws on any answer that is neither (network, auth, registry
 * error), so callers fail closed.
 */
export function npmHasVersion(name, version) {
  const r = spawnSync(npmBin(), ['view', `${name}@${version}`, 'version', '--json'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const out = String(r.stdout ?? '').trim();
  if (r.status === 0) {
    if (out === '') return false;
    const v = JSON.parse(out);
    return Array.isArray(v) ? v.includes(version) : v === version;
  }
  const text = `${out}\n${String(r.stderr ?? '')}`;
  if (/\bE404\b/.test(text)) return false;
  throw new Error(`npm view ${name}@${version} failed (exit ${r.status ?? r.signal}): ${text.trim().split('\n').slice(-3).join(' | ')}`);
}

/**
 * Every reason the CI release must not run (empty = every external first-party pin is exact, consistent and on npm).
 * `external` defaults to externalPins(root).
 */
export function releasePreflightProblems({ root = REPO, hasVersion = npmHasVersion, external } = {}) {
  let ext = external;
  try {
    ext ??= externalPins(root);
  } catch (e) {
    return [`cannot read the workspace packages (${e instanceof Error ? e.message : String(e)})`];
  }
  const { problems, pins } = pinProblems(ext);
  for (const p of pins) {
    let found;
    try {
      found = hasVersion(p.name, p.version);
    } catch (e) {
      problems.push(`${p.name}@${p.version}: cannot confirm it is on npm (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    if (!found) problems.push(`${p.name}@${p.version} (pinned by ${p.dirs.join(', ')}) is not on npm`);
  }
  return problems;
}

/**
 * The release: preflight, then audit-shipped, then `changeset publish`. `run(cmd, args)` returns an exit code
 * (injected in tests). Returns the process exit code.
 */
export function runRelease({ root = REPO, hasVersion = npmHasVersion, external, run, checkOnly = false, write = (s) => process.stderr.write(s), auditShipped = () => shippedProblems({ root, modes: ['root', 'dist', 'installed'] }) } = {}) {
  const problems = releasePreflightProblems({ root, hasVersion, external });
  if (problems.length) {
    write(
      'release: refused, nothing published.\n' +
        problems.map((p) => `  - ${p}\n`).join('') +
        'A first-party package this repo does not publish must be on npm, at the one exact version the workspaces pin,\n' +
        'BEFORE paradigm ships (else a user\'s install does not resolve). Publish it from its own repo, or move the pin\n' +
        '(`npm run gnomon:bump <version>` for @a-company/gnomon), then re-run this release.\n',
    );
    return 1;
  }
  write('release: preflight ok (every external first-party pin is exact and on npm)\n');
  if (checkOnly) return 0;
  // #audit-shipped (after the build, so dist is what ships): the root lock audits 0, dist inlines no third-party package
  // that should be external, and a fresh install of the packed tarballs audits 0 with clean installed dists.
  const shipped = auditShipped();
  if (shipped.length) {
    write(`release: refused, nothing published: what paradigm ships is not clean (scripts/audit-shipped.mjs).\n${shipped.map((p) => `  - ${p}\n`).join('')}`);
    return 1;
  }
  write('release: audit-shipped ok (0 vulnerabilities in the lock and a fresh install; nothing third-party inlined)\n');
  return run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['changeset', 'publish']);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const run = (cmd, args) => {
    const r = spawnSync(cmd, args, { cwd: REPO, stdio: 'inherit', shell: process.platform === 'win32' });
    return r.status ?? 1;
  };
  process.exitCode = runRelease({ run, checkOnly: process.argv.includes('--check') });
}
