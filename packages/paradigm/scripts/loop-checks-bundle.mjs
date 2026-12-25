// #loop-checks-bundle — the Gnomon built-in checker, as one folder (dist/loop-checks/):
//
//   loop-checks.mjs          every dependency inlined; imports only node: built-ins
//   sql-wasm.wasm            loaded by sql.js beside the script (__dirname), as in the MCP bundle
//   THIRD_PARTY_NOTICES      the licence text of each inlined package
//   manifest.json            {schema: 'paradigm-loop-checks:v1', version, entry, files: [{relativePath, sha256, size}],
//                             packages: [{name, version, license, lockKey}], trial: true (a trial build only)}
//
// The same sources give the same bytes: esbuild is deterministic, the manifest carries no time, and files are sorted.
// A release build reads only this checkout: a workspace package from its src folder, a third-party package and the wasm
// from node_modules inside it. A trial build (--trial) may read outside (a checkout whose node_modules are links), and its
// manifest says so with trial: true; the audit and verifyLoopChecks refuse that mark unless the caller asks for a trial copy.
// Gnomon re-hashes the folder against manifest.json before it runs anything; verifyLoopChecks does the same check.
import { createRequire, isBuiltin } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LOOP_CHECKS_SCHEMA, LOOP_CHECKS_ENTRY, LOOP_CHECKS_MANIFEST, sha256, verifyLoopChecks } from './loop-checks-manifest.mjs';

export { LOOP_CHECKS_SCHEMA, LOOP_CHECKS_ENTRY, verifyLoopChecks };

const WASM = 'sql-wasm.wasm';
const NOTICES = 'THIRD_PARTY_NOTICES';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = fs.realpathSync(path.resolve(PKG, '..', '..'));
const ENTRY = path.join(PKG, 'src', 'loop-checks', 'main.ts');
export const LOOP_CHECKS_OUT = path.join(PKG, 'dist', 'loop-checks');

// ESM has no require/__filename/__dirname; the bundled sql.js locates its wasm by __dirname.
const SHIM = [
  // where a check reads or writes is steered by these: cleared before any module of the checker runs
  "for (const __lcKey of ['HOME', 'XDG_STATE_HOME', 'PARADIGM_LEARNING_HOME', 'PARADIGM_IMPORT_EDGES_FILE']) delete process.env[__lcKey];",
  "import { createRequire as __lcCreateRequire } from 'node:module';",
  "import { fileURLToPath as __lcFileURLToPath } from 'node:url';",
  "import { dirname as __lcDirname } from 'node:path';",
  'const require = __lcCreateRequire(import.meta.url);',
  'const __filename = __lcFileURLToPath(import.meta.url);',
  'const __dirname = __lcDirname(__filename);',
].join(' ');

// zod 4 + esbuild: the bare `zod/v4` specifier must resolve to the root `zod` (which keeps its init call), as in
// build-mcp-bundle.mjs.
const ZOD_V4_ROOT = {
  name: 'zod-v4-root',
  setup(b) {
    b.onResolve({ filter: /^zod\/v4$/ }, (args) => b.resolve('zod', { resolveDir: args.resolveDir, kind: args.kind, importer: args.importer }));
  },
};

/** Directories one level below `dir` (for the `*` of a workspace pattern). */
function childDirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name));
}

/** The package directories of this checkout's workspaces (root package.json "workspaces"). */
export function workspaceDirs(repo = REPO) {
  const patterns = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).workspaces ?? [];
  const dirs = new Set();
  for (const pattern of patterns) {
    let bases = [repo];
    for (const seg of pattern.split('/')) bases = seg === '*' ? bases.flatMap(childDirs) : bases.map((b) => path.join(b, seg));
    for (const b of bases) if (fs.existsSync(path.join(b, 'package.json'))) dirs.add(b);
  }
  return [...dirs].sort();
}

/** Workspace package name -> its src/index.ts (bundled from there, never from its dist). */
function workspaceSources(repo = REPO) {
  const out = new Map();
  for (const dir of workspaceDirs(repo)) {
    const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name;
    const entry = path.join(dir, 'src', 'index.ts');
    if (name && fs.existsSync(entry)) out.set(name, entry);
  }
  return out;
}

/** The first problem with reading `realFile` (a resolved path), or null. Outside `repo` only a trial build may read. */
export function realPathProblem(realFile, repo = REPO, { trial = false } = {}) {
  const rel = path.relative(repo, realFile);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return null;
  return trial
    ? null
    : `${realFile} leaves the repository (${repo}): a release build reads only this checkout. A trial build (--trial) may, in a checkout whose node_modules are links`;
}

/** A workspace package is bundled from its src in this checkout, never from its dist or through node_modules. */
function workspacePlugin(sources) {
  return {
    name: 'workspace-src',
    setup(b) {
      b.onResolve({ filter: /^@a-company\// }, (args) => (sources.has(args.path) ? { path: sources.get(args.path) } : undefined));
    },
  };
}

/**
 * The aspect-suggest module is not part of the checker: the MCP tool that imports it is never served here. The import path is
 * held in a variable, so esbuild neither resolves nor reports it: it is made literal here, and then resolves to the stub.
 * Left alone, it would load from beside the bundle (outside the folder).
 */
const SUGGEST_STUB = {
  name: 'aspect-suggest-stub',
  setup(b) {
    b.onResolve({ filter: /aspect-suggest\.js$/ }, () => ({ path: 'aspect-suggest', namespace: 'loop-checks-stub' }));
    b.onLoad({ filter: /paradigm-mcp[\\/]src[\\/]tools[\\/]aspect-graph\.ts$/ }, (args) => {
      const source = fs.readFileSync(args.path, 'utf8');
      const contents = source.replace('import(/* webpackIgnore: true */ modulePath)', "import('../utils/aspect-suggest.js')");
      if (contents === source) return { errors: [{ text: 'the aspect-suggest import was not found: its stub must follow the source' }] };
      return { contents, loader: 'ts' };
    });
    b.onLoad({ filter: /.*/, namespace: 'loop-checks-stub' }, () => ({
      contents: "export function suggestAspects() { throw new Error('aspect suggestions are not part of the built-in checker'); }\n",
      loader: 'js',
    }));
  },
};

/** What the bundle must not have: an esbuild warning, or an import that is not a Node built-in. */
export function bundleOutputProblems({ warnings = [], externals = [] } = {}) {
  const problems = [];
  for (const w of warnings) problems.push(`esbuild warning: ${w.text}${w.location?.file ? ` (${w.location.file})` : ''}`);
  for (const e of externals) if (!isBuiltin(e.path)) problems.push(`imports ${e.path}, which is not a Node built-in`);
  return problems;
}

/**
 * The imports the written file holds, read from the file itself: a path that was in a variable is literal there once
 * minified, and the first build's report does not name it.
 */
export async function writtenImports(file) {
  const found = new Map();
  await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    plugins: [
      {
        name: 'written-imports',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === 'entry-point') return undefined;
            found.set(args.path, { path: args.path, kind: args.kind });
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });
  return [...found.values()];
}

/** The nearest package.json with a name, walking up from a file. */
function owningPackage(file) {
  let dir = path.dirname(file);
  for (;;) {
    const pj = path.join(dir, 'package.json');
    if (fs.existsSync(pj)) {
      const data = JSON.parse(fs.readFileSync(pj, 'utf8'));
      if (data.name) return { dir, name: data.name, version: data.version ?? '0.0.0', license: licenseOf(data) };
    }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

function licenseOf(pj) {
  if (typeof pj.license === 'string') return pj.license;
  if (pj.license && typeof pj.license.type === 'string') return pj.license.type;
  if (Array.isArray(pj.licenses) && pj.licenses[0]?.type) return pj.licenses[0].type;
  return 'UNKNOWN';
}

/**
 * The root package-lock.json key of an inlined package: its path inside this checkout (`node_modules/<name>`, nested by
 * full path, or `packages/<dir>` for a workspace package). A trial build's package outside the checkout takes its place
 * under the first node_modules of its real path. Null when neither.
 */
function lockKeyOf(dir) {
  const real = fs.realpathSync(dir);
  const rel = path.relative(REPO, real).split(path.sep).join('/');
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
  const posix = real.split(path.sep).join('/');
  const nm = posix.indexOf('/node_modules/');
  return nm >= 0 ? posix.slice(nm + 1) : null;
}

/** The licence file shipped with a package, if any (LICENSE, LICENCE, COPYING, NOTICE...). */
function licenseText(dir) {
  const names = fs.readdirSync(dir).filter((n) => /^(LICEN[CS]E|COPYING|NOTICE)([.-].*)?$/i.test(n)).sort();
  for (const n of names) {
    const abs = path.join(dir, n);
    if (fs.lstatSync(abs).isFile()) return fs.readFileSync(abs, 'utf8').trimEnd();
  }
  return null;
}

/**
 * Build the checker into `outDir` (replaced). Returns {manifest, inputs, externals, warnings}: the manifest, the files
 * bundled (relative to the package), the imports the bundle keeps and esbuild's warnings. Nothing is written outside
 * `outDir`. Throws when the build reads a file outside this checkout (unless trial), reads a workspace package's dist,
 * or its output has a warning or an import that is not a Node built-in.
 */
export async function buildLoopChecksReport({ outDir = LOOP_CHECKS_OUT, trial = false } = {}) {
  const version = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version;
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const result = await build({
    entryPoints: [ENTRY],
    outfile: path.join(outDir, LOOP_CHECKS_ENTRY),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    minify: true,
    treeShaking: true,
    legalComments: 'none',
    sourcemap: false,
    metafile: true,
    write: true,
    logLevel: 'silent',
    absWorkingDir: PKG,
    banner: { js: `#!/usr/bin/env node\n${SHIM}` },
    plugins: [ZOD_V4_ROOT, workspacePlugin(workspaceSources()), SUGGEST_STUB],
  });

  // the wasm sql.js loads, from the copy the MCP bundle uses (the same installed package)
  const req = createRequire(path.join(PKG, '..', 'paradigm-mcp', 'package.json'));
  const wasmSrc = path.join(path.dirname(req.resolve('sql.js')), WASM);

  // every file the build read, resolved: outside this checkout only a trial build may read; a workspace dist is never read
  const inputs = Object.keys(result.metafile.inputs).filter((i) => !i.startsWith('<') && !/^[a-z-]+:/.test(i)).sort();
  const reads = [...inputs.map((i) => path.resolve(PKG, i)), wasmSrc].filter((f) => fs.existsSync(f)).map((f) => fs.realpathSync(f));
  const dists = workspaceDirs().map((d) => path.join(fs.realpathSync(d), 'dist') + path.sep);
  const problems = [];
  for (const real of reads) {
    const p = realPathProblem(real, REPO, { trial });
    if (p) problems.push(p);
    if (dists.some((d) => real.startsWith(d))) problems.push(`${real} is a workspace package's dist: a workspace package is bundled from its src`);
  }
  const externals = Object.values(result.metafile.outputs).flatMap((o) => o.imports.map((i) => ({ path: i.path, kind: i.kind })));
  problems.push(...bundleOutputProblems({ warnings: result.warnings, externals: [...externals, ...(await writtenImports(path.join(outDir, LOOP_CHECKS_ENTRY)))] }));
  if (problems.length) throw new Error(`build-loop-checks: ${problems.join('\n  ')}`);

  // the inlined packages: every input file's owning package (node_modules, workspace links and this package alike)
  const owners = new Map();
  for (const real of reads.filter((f) => f !== fs.realpathSync(wasmSrc))) {
    const owner = owningPackage(real);
    if (owner && !owners.has(owner.dir)) owners.set(owner.dir, owner);
  }
  const packages = [...owners.values()]
    .map((o) => ({ name: o.name, version: o.version, license: o.license, lockKey: lockKeyOf(o.dir), dir: o.dir }))
    .sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name)));

  fs.copyFileSync(wasmSrc, path.join(outDir, WASM));

  const sections = packages.map((p) => {
    const text = licenseText(p.dir);
    return [`== ${p.name} ${p.version} (${p.license})`, text ?? `No licence file ships with ${p.name} ${p.version}; the licence named in its package.json is ${p.license}.`].join('\n');
  });
  const notices = [
    'THIRD PARTY NOTICES for the Paradigm loop checker (dist/loop-checks/loop-checks.mjs)',
    'Each package below is inlined into loop-checks.mjs. sql-wasm.wasm is sql.js (MIT) with SQLite (public domain).',
    '',
    ...sections.flatMap((s) => [s, '']),
  ].join('\n');
  fs.writeFileSync(path.join(outDir, NOTICES), `${notices.trimEnd()}\n`);

  const files = fs
    .readdirSync(outDir)
    .filter((n) => n !== LOOP_CHECKS_MANIFEST)
    .sort()
    .map((n) => {
      const buf = fs.readFileSync(path.join(outDir, n));
      return { relativePath: n, sha256: sha256(buf), size: buf.length };
    });
  if (!files.some((f) => f.relativePath === LOOP_CHECKS_ENTRY)) throw new Error(`build-loop-checks: ${LOOP_CHECKS_ENTRY} was not built`);
  const manifest = {
    schema: LOOP_CHECKS_SCHEMA,
    version,
    entry: LOOP_CHECKS_ENTRY,
    files,
    packages: packages.map(({ name, version: v, license, lockKey }) => ({ name, version: v, license, lockKey })),
    ...(trial ? { trial: true } : {}),
  };
  fs.writeFileSync(path.join(outDir, LOOP_CHECKS_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return {
    manifest,
    inputs: inputs.map((i) => i.split(path.sep).join('/')),
    externals: externals.map((e) => ({ path: e.path, kind: e.kind })),
    warnings: result.warnings,
  };
}

/** The manifest of the checker built into `outDir` (see buildLoopChecksReport). */
export async function buildLoopChecks(options = {}) {
  return (await buildLoopChecksReport(options)).manifest;
}
