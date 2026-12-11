#!/usr/bin/env node
/**
 * @symbol #gnomon-bump
 *
 * `npm run gnomon:bump -- <version>` (or `node scripts/gnomon-bump.mjs <version>`): moves paradigm's exact pin on
 * @a-company/gnomon, which is built and published from ascend42/a-gnomon. Refuses (exit 1, one line) unless
 *   - <version> is an exact semver version (no range, no tag);
 *   - @a-company/gnomon@<version> is on npm (`npm view`; a registry error refuses too);
 *   - its tarball carries launcher/launch.js (`npm pack --dry-run --json`), the entry paradigm's `gnomon` trampoline
 *     (packages/paradigm/bin/gnomon.js) imports.
 * Then it writes the pin in every PIN_FILES package.json (paradigm and paradigm-mcp, which must agree:
 * scripts/release.mjs refuses two versions) and runs `npm install --package-lock-only --ignore-scripts` to update
 * package-lock.json. Commit all three.
 *
 * Node >= 24; node: built-ins only. Pure parts are tested in packages/paradigm/tests/gnomon-bump.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACKAGE = '@a-company/gnomon';
/** The package.json files that pin PACKAGE, repo-relative. */
export const PIN_FILES = Object.freeze(['packages/paradigm/package.json', 'packages/paradigm-mcp/package.json']);
/** The file the trampoline needs inside the gnomon tarball (npm pack lists paths without the `package/` prefix). */
export const LAUNCHER = 'launcher/launch.js';

const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const USAGE = 'usage: node scripts/gnomon-bump.mjs <exact version>   (e.g. 8.2.6)';

/** { version } or { error }: exactly one argument, an exact semver version. Pure. */
export function parseArgs(argv) {
  if (argv.length !== 1) return { error: USAGE };
  const [v] = argv;
  if (!EXACT_SEMVER.test(v)) return { error: `"${v}" is not an exact version (a range, tag or "v" prefix is refused); ${USAGE}` };
  return { version: v };
}

const PIN_RE = /("@a-company\/gnomon"\s*:\s*")([^"]*)(")/g;

/**
 * `text` (a package.json) with its single @a-company/gnomon dependency set to `version`, formatting kept. Throws
 * unless the file names PACKAGE exactly once, in a shipped dependency field. Pure.
 */
export function setPin(text, version, label = 'package.json') {
  const hits = [...text.matchAll(PIN_RE)];
  if (hits.length !== 1) throw new Error(`${label} names ${PACKAGE} ${hits.length} times, expected exactly once`);
  const out = text.replace(PIN_RE, (_m, a, _old, c) => `${a}${version}${c}`);
  const pj = JSON.parse(out);
  const field = ['dependencies', 'optionalDependencies', 'peerDependencies'].find((f) => pj[f]?.[PACKAGE] !== undefined);
  if (!field || pj[field][PACKAGE] !== version) throw new Error(`${label}: ${PACKAGE} is not a dependency`);
  return out;
}

/**
 * Problems with `npm pack <PACKAGE>@<version> --dry-run --json` output (empty = it is that package at that version and
 * carries LAUNCHER). Accepts npm's array form and its keyed-by-name form. Pure.
 */
export function packProblems(json, version) {
  let parsed;
  try {
    parsed = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return ['npm pack --dry-run --json gave no JSON'];
  }
  const entries = Array.isArray(parsed) ? parsed : Object.values(parsed ?? {});
  const entry = entries.find((e) => e && e.name === PACKAGE);
  if (!entry) return [`npm pack listed no ${PACKAGE} tarball`];
  if (entry.version !== version) return [`npm pack listed ${PACKAGE}@${entry.version}, not ${version}`];
  const files = (entry.files ?? []).map((f) => String(f.path).replace(/^package\//, ''));
  return files.includes(LAUNCHER) ? [] : [`${PACKAGE}@${version} has no ${LAUNCHER} in its tarball (paradigm's gnomon trampoline imports it)`];
}

function npm(args, cwd = REPO) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

const lastLine = (s) => String(s ?? '').trim().split('\n').filter(Boolean).slice(-1)[0] ?? '';

/** null when PACKAGE@version is on npm, else the one-line reason (a registry error is a reason: fail closed). */
export function registryProblem(version, run = (args) => npm(args)) {
  const r = run(['view', `${PACKAGE}@${version}`, 'version', '--json']);
  if (r.status === 0) {
    const out = String(r.stdout ?? '').trim();
    let v = null;
    try {
      v = out ? JSON.parse(out) : null;
    } catch {
      v = out;
    }
    if (Array.isArray(v) ? v.includes(version) : v === version) return null;
    return `${PACKAGE}@${version} is not on npm`;
  }
  if (/\bE404\b/.test(`${r.stdout}\n${r.stderr}`)) return `${PACKAGE}@${version} is not on npm`;
  return `cannot confirm ${PACKAGE}@${version} is on npm (npm view exit ${r.status}): ${lastLine(r.stderr)}`;
}

/** The exit code. `run(args)` runs npm in `root` (injected in tests, which never reach the network). */
export function main(argv, { root = REPO, run = (args) => npm(args, root), write = (s) => process.stderr.write(s) } = {}) {
  const refuse = (why) => (write(`gnomon:bump: refused: ${why}\n`), 1);
  const args = parseArgs(argv);
  if (args.error) return refuse(args.error);
  const { version } = args;
  const missing = registryProblem(version, run);
  if (missing) return refuse(missing);
  const pack = run(['pack', `${PACKAGE}@${version}`, '--dry-run', '--json']);
  if (pack.status !== 0) return refuse(`npm pack ${PACKAGE}@${version} --dry-run failed (exit ${pack.status}): ${lastLine(pack.stderr)}`);
  const bad = packProblems(String(pack.stdout ?? ''), version);
  if (bad.length) return refuse(bad[0]);
  let next;
  try {
    next = PIN_FILES.map((f) => [f, setPin(readFileSync(path.join(root, f), 'utf8'), version, f)]);
  } catch (e) {
    return refuse(e instanceof Error ? e.message : String(e));
  }
  for (const [f, text] of next) writeFileSync(path.join(root, f), text);
  write(`gnomon:bump: pinned ${PACKAGE}@${version} in ${PIN_FILES.join(', ')}\n`);
  const lock = run(['install', '--package-lock-only', '--ignore-scripts']);
  if (lock.status !== 0) {
    write(`gnomon:bump: the pins are written, but updating package-lock.json failed (exit ${lock.status}): ${lastLine(lock.stderr)}\n`);
    return 1;
  }
  write('gnomon:bump: package-lock.json updated; commit the two package.json files and the lock\n');
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
