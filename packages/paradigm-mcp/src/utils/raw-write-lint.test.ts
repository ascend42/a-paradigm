// @keeps a raw write, append, mkdir, rename, copy, chmod or delete in the CLI, the MCP server, the packages they import or the plugin's Node scripts is only in a file the allowlist names
/**
 * The lint that keeps the raw-write class closed (9.0 reviews N2, the third
 * look and the fourth check): every raw call that writes, appends, makes a
 * folder, renames, copies, changes mode or times, opens for writing or
 * deletes is counted per file, in packages/paradigm/src,
 * packages/paradigm-mcp/src, every @a-company package either imports at run
 * time (SCANNED below) and plugins/paradigm/scripts. A file may hold one only
 * when raw-write-allowlist.json lists it, with its count, one of five classes
 * and a reason read from that file's own write sites:
 *
 *   home            the target is outside any path a repository controls
 *                   (the user home, the machine home, a system temp folder);
 *                   the row says which
 *   person-command  a command a person runs whose plain purpose is to write
 *                   those files, reachable from no MCP tool, hook, migrate,
 *                   refactor, reindex or doctor; the row names the command
 *   test-helper     a helper only tests import
 *   guarded-writer  a writer in a package that cannot import safe-write.ts,
 *                   which refuses links itself; the row names the test
 *   unreached       an exported writer of an imported package that neither
 *                   the CLI nor the MCP server calls; the row lists the
 *                   names and this test fails when either package uses one
 *
 * Everything else goes through utils/safe-write.ts, which is the one file
 * exempt by name (it is the writer). A new file with a raw call, or one more
 * in a listed file, fails here. Not counted: `mkdtempSync` (it makes a fresh
 * folder under the system temp folder) and child processes.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import allowlist from './raw-write-allowlist.json' with { type: 'json' };
import { SCANNED } from './test-scanned-packages.js';

const PACKAGES = path.resolve(__dirname, '..', '..', '..');
const SYNC = /(?<![\w$])(?:writeFileSync|appendFileSync|mkdirSync|renameSync|rmSync|rmdirSync|unlinkSync|copyFileSync|cpSync|createWriteStream|symlinkSync|linkSync|truncateSync|chmodSync|lchmodSync|utimesSync|lutimesSync)\(/g;
/** The promise and callback forms, by the names the packages import fs under. */
const ASYNC_NAMES = ['writeFile', 'appendFile', 'mkdir', 'rename', 'rm', 'rmdir', 'unlink', 'copyFile', 'cp', 'symlink', 'truncate', 'chmod', 'utimes'];
const ASYNC = new RegExp(`(?<![\\w$.])(?:fs|fsp|fsPromises|promises)\\.(?:promises\\.)?(?:${ASYNC_NAMES.join('|')})\\(`, 'g');
/** openSync, and the promise or callback `fs.open`. */
const OPEN = /(?<![\w$])openSync\(|(?<![\w$.])(?:fs|fsp|fsPromises|promises)\.(?:promises\.)?open\(/g;
/** An open that only reads: one argument, the literal 'r' flag, or O_RDONLY with no write flag on the line. */
const READ_OPEN = /(?:openSync|\bopen)\([^,()]*\)|(?:openSync|\bopen)\([^)]*,\s*'r'\s*[,)]|O_RDONLY(?![^\n]*O_(?:WRONLY|RDWR|APPEND|CREAT|TRUNC))/;
/** `import { writeFile, rm as remove } from 'fs/promises'`: the local names of the calls that write. */
const NAMED_IMPORT = /import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?fs\/promises['"]|(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:await\s+import|require)\(\s*['"](?:node:)?fs\/promises['"]\s*\)/g;
const EXEMPT = new Set(['paradigm-mcp/src/utils/safe-write.ts']);
const CLASSES = new Set(['home', 'person-command', 'test-helper', 'guarded-writer', 'unreached']);

/**
 * What is scanned: the two packages, every @a-company package either one
 * imports at run time, and the plugin's Node scripts.
 *
 * Worked out from `packages/paradigm/package.json`, `packages/paradigm-mcp/
 * package.json` and `packages/paradigm/tsup.config.ts`: the CLI build inlines
 * every `@a-company/*` import but warpline and gnomon (`noExternal`), for the
 * `index`, `mcp`, `sentinel` and `sentinel-mcp` entries, so all of these are
 * BUNDLED into the published `@a-company/paradigm`: paradigm-mcp, sentinel,
 * university-core, purpose-core, premise-core, portal-core, probe-core and
 * paradigm-logger. `@a-company/warpline` (optional) and `@a-company/gnomon`
 * (pinned) stay external and are kept in their own repositories' checks.
 * 'the list matches the imports' below fails when a new @a-company import
 * appears that is not scanned.
 */
export { SCANNED };
/** External at build time, so not scanned here. */
const EXTERNAL = new Set(['@a-company/warpline', '@a-company/gnomon']);
/** Named only inside text the CLI generates for a project (an import line in a rules file), never imported by the CLI itself. */
const IN_GENERATED_TEXT = new Set(['@a-company/portal-sdk', '@a-company/portal-manager']);
/** Imported lazily by `paradigm portal watch` only when a person installed it; not a dependency, so the build inlines none of it. */
const NOT_INSTALLED = new Set(['@a-company/portal-viewer']);
const PLUGIN_SCRIPTS = '../plugins/paradigm/scripts';

function namedPromiseCalls(text: string): { writes: RegExp | null; opens: RegExp | null } {
  const writes: string[] = [];
  const opens: string[] = [];
  for (const m of text.matchAll(NAMED_IMPORT)) {
    for (const part of (m[1] ?? m[2] ?? '').split(',')) {
      const [orig, local] = part.trim().split(/\s+as\s+|\s*:\s*/);
      if (!orig) continue;
      if (ASYNC_NAMES.includes(orig)) writes.push((local ?? orig).trim());
      else if (orig === 'open') opens.push((local ?? orig).trim());
    }
  }
  const call = (names: string[]): RegExp | null => (names.length ? new RegExp(`(?<![\\w$.])(?:${names.join('|')})\\(`, 'g') : null);
  return { writes: call(writes), opens: call(opens) };
}

export function countRaw(text: string): number {
  let n = 0;
  const named = namedPromiseCalls(text);
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    n += (line.match(SYNC) ?? []).length + (line.match(ASYNC) ?? []).length;
    const isImport = /^\s*import\s/.test(line) || /=\s*(?:await\s+import|require)\(/.test(line);
    if (named.writes && !isImport) n += (line.match(named.writes) ?? []).length;
    const opens = (line.match(OPEN) ?? []).length + (named.opens && !isImport ? (line.match(named.opens) ?? []).length : 0);
    if (opens && !READ_OPEN.test(line)) n += opens;
  }
  return n;
}

const CODE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '__fixtures__' || e.name === 'platform-ui' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (CODE.test(e.name) && !/\.test\.[cm]?[tj]sx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/**
 * The plugin's shell scripts: a script can hold Node code (`node -e '...'`) whose raw writes the code scan above
 * would never see (fifth check, J: migrate-to-plugin.sh unlinks and rewrites a project's .mcp.json that way). The
 * same counter reads them; its call names (`fs.writeFileSync(`, ...) do not occur in shell text.
 */
function shellScripts(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.sh')).map((e) => path.join(dir, e.name));
}

function scannedFiles(): Array<{ rel: string; abs: string }> {
  const out: Array<{ rel: string; abs: string }> = [];
  for (const base of [...Object.values(SCANNED), PLUGIN_SCRIPTS]) {
    for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
      out.push({ rel: path.relative(PACKAGES, abs).split(path.sep).join('/'), abs });
    }
  }
  for (const abs of shellScripts(path.join(PACKAGES, ...PLUGIN_SCRIPTS.split('/')))) {
    out.push({ rel: path.relative(PACKAGES, abs).split(path.sep).join('/'), abs });
  }
  return out;
}

/** A barrel's `export { a, b } from './x.js'` names a function without calling it: such statements are not callers. */
function withoutReExports(text: string): string {
  return text.replace(/export\s*(?:type\s*)?\{[^}]*\}\s*from\s*['"][^'"]+['"];?/g, '');
}

type Row = { count: number; class: string; why: string; unreached?: string[] };
const rows = (allowlist as unknown as { files: Record<string, Row> }).files;

describe('raw file writes', () => {
  it('the counter sees every call name, and skips comments and read-only opens', () => {
    expect(countRaw("fs.writeFileSync(a, b); fs.appendFileSync(a, b);\nfs.mkdirSync(d);\nfs.renameSync(a, b); fs.rmSync(a); fs.unlinkSync(a); fs.rmdirSync(a);\nfs.copyFileSync(a, b); fs.cpSync(a, b); fs.createWriteStream(a);")).toBe(10);
    expect(countRaw("await fs.writeFile(a, b);\nawait fs.promises.mkdir(d);\nawait fsp.rm(d);\nawait fs.rename(a, b); await fs.unlink(a); await fs.copyFile(a, b); await fs.appendFile(a, b);")).toBe(7);
    expect(countRaw("const fd = fs.openSync(p, 'w');\nfs.openSync(p, O_WRONLY | O_CREAT);\nfs.closeSync(fs.openSync(p, 'wx'));")).toBe(3);
    expect(countRaw("fd = fs.openSync(p, 'r');\nfd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);\n// fs.writeFileSync(a, b)\n * fs.rmSync(a)")).toBe(0);
    expect(countRaw('writeStateFile(a, b); safeMkdirAt(d); safeRename(a, b); safeRemoveDir(d); safeCopyFile(a, b); removeStateFile(a);')).toBe(0);
  });

  it('the counter reads Node code inside a shell script, and the plugin shell scripts are scanned', () => {
    expect(countRaw("  node -e \"\n    const fs = require('fs');\n    fs.unlinkSync(path);\n    fs.writeFileSync(path, JSON.stringify(cfg));\n  \"\n  rm -f \"$f\"")).toBe(2);
    const scanned = scannedFiles().map((f) => f.rel);
    expect(scanned).toContain('../plugins/paradigm/scripts/migrate-to-plugin.sh');
    expect(scanned).toContain('../plugins/paradigm/scripts/paradigm-resolve.sh');
  });

  it('the counter sees chmod, utimes, a writing fs.open and named imports from fs/promises', () => {
    expect(countRaw('fs.chmodSync(p, 0o755); fs.utimesSync(p, a, m);\nawait fs.promises.chmod(p, 0o755); await fsp.utimes(p, a, m);')).toBe(4);
    expect(countRaw("const h = await fs.promises.open(p, 'w');\nfs.open(p, 'a', cb);\nconst r = await fsp.open(p, 'r');\nconst d = await fsp.open(p);")).toBe(2);
    expect(countRaw("import { writeFile, appendFile, mkdir, rm, rename, cp, copyFile, readFile } from 'fs/promises';\nawait writeFile(a, b); await appendFile(a, b); await mkdir(d); await rm(d); await rename(a, b); await cp(a, b); await copyFile(a, b); await readFile(a);")).toBe(7);
    expect(countRaw("import { rm as remove, open } from 'node:fs/promises';\nawait remove(d);\nconst h = await open(p, 'w');\nconst r = await open(p, 'r');\nobj.remove(x);")).toBe(2);
    expect(countRaw("const { writeFile } = require('fs/promises');\nwriteFile(a, b);")).toBe(1);
    // the same names with no such import are another module's functions
    expect(countRaw('await writeFile(a, b); await rm(d);')).toBe(0);
  });

  it('the list of scanned packages matches what the CLI and the MCP server import and what the build inlines', () => {
    const imported = new Set<string>();
    for (const base of ['paradigm/src', 'paradigm-mcp/src']) {
      for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
        for (const m of fs.readFileSync(abs, 'utf8').matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](@a-company\/[a-z0-9-]+)/g)) imported.add(m[1]);
      }
    }
    const unscanned = [...imported].filter((name) => !(name in SCANNED) && !EXTERNAL.has(name) && !IN_GENERATED_TEXT.has(name) && !NOT_INSTALLED.has(name));
    expect(unscanned).toEqual([]);
    for (const name of [...IN_GENERATED_TEXT, ...NOT_INSTALLED]) {
      const deps = ['paradigm', 'paradigm-mcp'].map((p) => JSON.parse(fs.readFileSync(path.join(PACKAGES, p, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>);
      for (const d of deps) expect(d.dependencies?.[name] ?? d.devDependencies?.[name], `${name} is not a dependency`).toBeUndefined();
    }
    // the build inlines every @a-company import but the external ones
    const tsup = fs.readFileSync(path.join(PACKAGES, 'paradigm', 'tsup.config.ts'), 'utf8');
    expect(tsup).toContain('noExternal: [/^@a-company\\/(?!(?:warpline|gnomon)(?:\\/|$))/]');
    for (const dir of Object.values(SCANNED)) expect(fs.existsSync(path.join(PACKAGES, ...dir.split('/'))), dir).toBe(true);
    expect(fs.readdirSync(path.join(PACKAGES, PLUGIN_SCRIPTS)).some((f) => f.endsWith('.cjs'))).toBe(true);
  });

  it('no file outside the allowlist has a raw write, and no listed file has more than its count', () => {
    const over: string[] = [];
    for (const { rel, abs } of scannedFiles()) {
      if (EXEMPT.has(rel)) continue;
      const n = countRaw(fs.readFileSync(abs, 'utf8'));
      const allowed = rows[rel]?.count ?? 0;
      if (n > allowed) over.push(`${rel}: ${n} raw call(s), ${allowed} allowed. Use writeStateFile / appendStateFile / removeStateFile / safeMkdirAt / safeRename / safeRemoveDir / safeCopyFile from utils/safe-write.ts`);
    }
    expect(over).toEqual([]);
  });

  it('every allowlist row names a file that exists, holds exactly its count, has one of the five classes and says why', () => {
    for (const [rel, row] of Object.entries(rows)) {
      expect(CLASSES.has(row.class), `${rel}: class ${row.class}`).toBe(true);
      expect(row.why.length, rel).toBeGreaterThan(30);
      const abs = path.join(PACKAGES, ...rel.split('/'));
      expect(fs.existsSync(abs), rel).toBe(true);
      // a stale row (a file since converted) is removed, not left
      expect(countRaw(fs.readFileSync(abs, 'utf8')), `${rel}: the row's count`).toBe(row.count);
      if (row.class === 'home') expect(row.why, rel).toMatch(/user home|machine home|system temp|brain home/);
      // names the command a person runs: a `paradigm ...` / `sentinel ...` command, or the script itself for a shell script
      if (row.class === 'person-command') expect(row.why, rel).toMatch(rel.endsWith('.sh') ? new RegExp('`' + path.basename(rel).replace(/[.]/g, '\\.') + '`') : /`(?:paradigm|sentinel) [a-z]/);
      if (row.class === 'test-helper') expect(rel.includes('test-') || rel.includes('leak-probe') || rel.includes('fixture'), rel).toBe(true);
      // a writer that checks for links itself names the test that holds it, and that test exists
      if (row.class === 'guarded-writer') {
        const test = /`([^`]+\.test\.ts)`/.exec(row.why)?.[1];
        expect(test, `${rel}: names its test`).toBeTruthy();
        expect(fs.existsSync(path.join(PACKAGES, '..', ...(test as string).split('/'))), `${rel}: ${test}`).toBe(true);
      }
      // an exported writer of an imported package that neither the CLI nor the MCP server calls: the row lists the names, and none appears in the two packages
      if (row.class === 'unreached') {
        expect(Array.isArray(row.unreached) && row.unreached.length > 0, `${rel}: lists the exported names`).toBe(true);
        const names = new RegExp(`\\b(?:${(row.unreached as string[]).join('|')})\\b`);
        // looked for in EVERY scanned package (fifth check, J: it used to look in the CLI and the MCP server only, so
        // a call from sentinel or another inlined package would have passed), the file that defines them aside
        const users = Object.values(SCANNED).flatMap((base) => sources(path.join(PACKAGES, ...base.split('/')))).filter((abs) => path.relative(PACKAGES, abs).split(path.sep).join('/') !== rel && names.test(withoutReExports(fs.readFileSync(abs, 'utf8'))));
        expect(users.map((u) => path.relative(PACKAGES, u)), `${rel}: called from a package the CLI or the MCP server loads`).toEqual([]);
      }
    }
  });
});
