// #loop-checks-bundle — the Gnomon built-in checker, as one folder (dist/loop-checks/):
//
//   loop-checks.mjs          every dependency inlined; imports only node: built-ins
//   sql-wasm.wasm            loaded by sql.js beside the script (__dirname), as in the MCP bundle
//   THIRD_PARTY_NOTICES      the licence text of each inlined package
//   manifest.json            {schema: 'paradigm-loop-checks:v1', version, entry, files: [{relativePath, sha256, size}],
//                             packages: [{name, version, license}]}
//
// The same sources give the same bytes: esbuild is deterministic, the manifest carries no time, and files are sorted.
// Gnomon re-hashes the folder against manifest.json before it runs anything; verifyLoopChecks does the same check.
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LOOP_CHECKS_SCHEMA, LOOP_CHECKS_ENTRY, LOOP_CHECKS_MANIFEST, sha256, verifyLoopChecks } from './loop-checks-manifest.mjs';

export { LOOP_CHECKS_SCHEMA, LOOP_CHECKS_ENTRY, verifyLoopChecks };

const WASM = 'sql-wasm.wasm';
const NOTICES = 'THIRD_PARTY_NOTICES';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(PKG, 'src', 'loop-checks', 'main.ts');
export const LOOP_CHECKS_OUT = path.join(PKG, 'dist', 'loop-checks');

// ESM has no require/__filename/__dirname; the bundled sql.js locates its wasm by __dirname.
const SHIM = [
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
 * The root package-lock.json key of an inlined package: `node_modules/<name>` (nested ones by their full path), or
 * `packages/<dir>` for a workspace package. Null when neither. The release audit checks the version at this key.
 */
function lockKeyOf(dir) {
  const d = dir.split(path.sep).join('/');
  const nm = d.indexOf('/node_modules/');
  if (nm >= 0) return d.slice(nm + 1);
  const ws = d.indexOf('/packages/');
  return ws >= 0 ? d.slice(ws + 1) : null;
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
 * Build the checker into `outDir` (replaced). Returns the manifest. Nothing is written outside `outDir`, except that
 * esbuild writes no metafile and no sourcemap.
 */
export async function buildLoopChecks({ outDir = LOOP_CHECKS_OUT } = {}) {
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
    plugins: [ZOD_V4_ROOT],
  });

  // the inlined packages: every input file's owning package (node_modules, workspace links and this package alike)
  const owners = new Map();
  for (const input of Object.keys(result.metafile.inputs)) {
    if (input.startsWith('<') || input.includes('node:')) continue;
    const owner = owningPackage(path.resolve(PKG, input));
    if (owner && !owners.has(owner.dir)) owners.set(owner.dir, owner);
  }
  const packages = [...owners.values()]
    .map((o) => ({ name: o.name, version: o.version, license: o.license, lockKey: lockKeyOf(o.dir), dir: o.dir }))
    .sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name)));

  // the wasm sql.js loads, from the copy the MCP bundle uses (the same installed package)
  const req = createRequire(path.join(PKG, '..', 'paradigm-mcp', 'package.json'));
  fs.copyFileSync(path.join(path.dirname(req.resolve('sql.js')), 'sql-wasm.wasm'), path.join(outDir, WASM));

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
  };
  fs.writeFileSync(path.join(outDir, LOOP_CHECKS_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
