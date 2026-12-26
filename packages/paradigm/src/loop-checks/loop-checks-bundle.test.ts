// @covers #loop-checks-bundle:standalone
/**
 * The Gnomon built-in checker (dist/loop-checks). It is built into a temp folder (never over the shipped one), the
 * folder runs alone with no node_modules above it and an empty environment, and a crash or an unhandled rejection exits
 * 2 with the reason. The build is deterministic, reads only this checkout (a trial build may read the linked node_modules)
 * and fails on any esbuild warning or any import that is not a Node built-in. A changed file no longer matches its manifest.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { isBuiltin } from 'module';
import { pathToFileURL } from 'url';
import { rebuildStaticFiles } from '../../../paradigm-mcp/src/tools/reindex.js';
import { spawnSync } from 'child_process';
import {
  buildLoopChecks,
  buildLoopChecksReport,
  verifyLoopChecks,
  realPathProblem,
  bundleOutputProblems,
  writtenImports,
  LOOP_CHECKS_SCHEMA,
} from '../../scripts/loop-checks-bundle.mjs';

const PKG = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(PKG, '..', '..');
const dirs: string[] = [];
const tmp = (prefix: string): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
};
const sha = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** The trial build every test copies from: this worktree links its node_modules, so only a trial build may read them. */
let BUILT: string;

beforeAll(async () => {
  BUILT = tmp('loop-checks-built-');
  await buildLoopChecks({ outDir: BUILT, trial: true });
}, 300_000);

afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A small project the built-ins can read: one aspect with an anchor, one flow, a portal and a config. */
function fixtureProject(): string {
  const root = tmp('loop-checks-fixture-');
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), "version: '1.0'\nproject: fixture\n");
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const a = 1;\nconst b = 2;\n');
  fs.writeFileSync(path.join(root, 'portal.yaml'), "version: '1.0'\ngates:\n  ^cart-valid:\n    description: the cart is valid\n");
  fs.writeFileSync(path.join(root, '.purpose'), [
    'name: fixture',
    'description: checker fixture',
    'aspects:',
    '  ~alpha:',
    '    description: alpha aspect',
    '    anchors:',
    '      - src/a.ts:1-2',
    'flows:',
    '  checkout-flow:',
    '    description: fixture flow',
    '    steps:',
    '      - action: validate the cart',
    '        symbol: ^cart-valid',
    '',
  ].join('\n'));
  return root;
}

/** Copy the built folder and nothing else. */
function copyDistAlone(from: string = BUILT): string {
  const dest = tmp('loop-checks-alone-');
  for (const n of fs.readdirSync(from)) {
    fs.copyFileSync(path.join(from, n), path.join(dest, n));
  }
  return dest;
}

function runBuiltin(copy: string, cwd: string, name: string, args?: object) {
  const argv = [path.join(copy, 'loop-checks.mjs'), 'loop', 'builtin', name, '--json'];
  if (args) argv.push('--args', JSON.stringify(args));
  // an empty environment: no PATH, no HOME, no TMPDIR
  const r = spawnSync(process.execPath, argv, { cwd, env: {}, encoding: 'utf8', timeout: 120_000 });
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(r.stdout) as Record<string, unknown>;
  } catch { /* checked below */ }
  return { status: r.status, json, stderr: r.stderr, stdout: r.stdout };
}

/** The same run with a script loaded first (--import), to make the checker crash or start a program on purpose. */
function runWithPreload(copy: string, cwd: string, name: string, preload: string) {
  const pre = path.join(tmp('loop-checks-preload-'), 'preload.mjs');
  fs.writeFileSync(pre, preload);
  const argv = ['--import', pathToFileURL(pre).href, path.join(copy, 'loop-checks.mjs'), 'loop', 'builtin', name, '--json'];
  const r = spawnSync(process.execPath, argv, { cwd, env: {}, encoding: 'utf8', timeout: 120_000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('dist/loop-checks runs alone', () => {
  it('runs every built-in in an empty folder against a fixture and gives each its verdict', () => {
    const copy = copyDistAlone();
    // no node_modules anywhere above the copy
    for (let d = copy; ; d = path.dirname(d)) {
      expect(fs.existsSync(path.join(d, 'node_modules'))).toBe(false);
      if (path.dirname(d) === d) break;
    }
    const project = fixtureProject();

    const reindex = runBuiltin(copy, project, 'paradigm.reindex');
    expect(reindex).toMatchObject({ status: 0, json: { builtin: 'paradigm.reindex', ok: true, failed: 0 } });
    expect(fs.existsSync(path.join(project, '.paradigm', 'aspect-graph.db'))).toBe(true);

    const purpose = runBuiltin(copy, project, 'paradigm.purpose-validate');
    expect(purpose).toMatchObject({ status: 0, json: { builtin: 'paradigm.purpose-validate', ok: true } });

    const flows = runBuiltin(copy, project, 'paradigm.flow-check');
    expect(flows).toMatchObject({ status: 0, json: { builtin: 'paradigm.flow-check', ok: true, passed: 1, failed: 0 } });
    expect(flows.json).not.toHaveProperty('reason');

    // a check that judged and failed says the first problems at the top level
    const gates = fs.readFileSync(path.join(project, 'portal.yaml'), 'utf8');
    fs.writeFileSync(path.join(project, 'portal.yaml'), 'version: "1.0.0"\ngates: {}\n');
    expect(runBuiltin(copy, project, 'paradigm.flow-check')).toMatchObject({ status: 1, json: { ok: false, failed: 1, reason: '$checkout-flow: ^cart-valid is a gate portal.yaml does not have' } });
    fs.writeFileSync(path.join(project, 'portal.yaml'), gates);

    const affected = runBuiltin(copy, project, 'paradigm.flow-affected', { symbol: '^cart-valid' });
    expect(affected).toMatchObject({ status: 0, json: { builtin: 'paradigm.flow-affected', ok: true } });

    const ripple = runBuiltin(copy, project, 'paradigm.ripple', { symbol: '~alpha' });
    expect(ripple).toMatchObject({ status: 0, json: { builtin: 'paradigm.ripple', ok: true } });

    // the checker's reindex records no baseline (an edit nobody accepted is never one): drift cannot judge the anchor yet, so exit 2
    const drift = runBuiltin(copy, project, 'paradigm.drift');
    expect(drift).toMatchObject({ status: 2, json: { builtin: 'paradigm.drift', ok: false, passed: 0, failed: 0 } });
    expect(String(drift.json?.error)).toContain('no recorded baseline');

    // git.clean is not part of the checker
    const git = runBuiltin(copy, project, 'git.clean');
    expect(git).toMatchObject({ status: 2, json: { builtin: 'git.clean', ok: false } });
    expect(String(git.json?.error)).toContain('Gnomon runs git itself');
  }, 300_000);

  it('a drift check before any reindex exits 2 (no data), never a pass', () => {
    const copy = copyDistAlone();
    const project = fixtureProject();
    const drift = runBuiltin(copy, project, 'paradigm.drift');
    expect(drift).toMatchObject({ status: 2, json: { builtin: 'paradigm.drift', ok: false, passed: 0, failed: 0 } });
    expect(String(drift.json?.error)).toContain('has not been built');
  }, 120_000);

  it('a project with no Paradigm files gets the plain reason, exit 2', () => {
    const copy = copyDistAlone();
    const empty = tmp('loop-checks-empty-');
    const r = runBuiltin(copy, empty, 'paradigm.purpose-validate');
    expect(r).toMatchObject({ status: 2, json: { ok: false, error: 'This project has no Paradigm files, so this check has nothing to look at.' } });
  }, 120_000);

  it('an uncaught exception after the checker starts exits 2 with the reason, not 1', () => {
    const copy = copyDistAlone();
    const r = runWithPreload(copy, fixtureProject(), 'paradigm.purpose-validate', "setTimeout(() => { throw new Error('boom from the test'); }, 0);\n");
    expect(r.status).toBe(2);
    expect(r.stdout).toContain('boom from the test');
  }, 120_000);

  it('an unhandled rejection after the checker starts exits 2 with the reason', () => {
    const copy = copyDistAlone();
    const r = runWithPreload(copy, fixtureProject(), 'paradigm.purpose-validate', "setTimeout(() => { Promise.reject(new Error('rejected from the test')); }, 0);\n");
    expect(r.status).toBe(2);
    expect(r.stdout).toContain('rejected from the test');
  }, 120_000);

  it('a program started with a callback gets "not found" in the callback and does not crash the checker', () => {
    const copy = copyDistAlone();
    const preload = [
      "import { createRequire } from 'module';",
      "setTimeout(() => { createRequire(import.meta.url)('node:child_process').exec('echo hi', () => {}); }, 200);",
      '',
    ].join('\n');
    const r = runWithPreload(copy, fixtureProject(), 'paradigm.purpose-validate', preload);
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain('ENOENT');
  }, 120_000);
});

/** Logs every read of a file below the working folder that was not opened with both O_NOFOLLOW and O_NONBLOCK. */
const WATCH_READS = (log: string) => `
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
const root = fs.realpathSync(process.cwd()) + path.sep;
const append = fs.appendFileSync.bind(fs);
const needed = fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
let inside = false;
const look = (name, file, flags) => {
  if (inside || typeof file !== 'string' || !path.resolve(file).startsWith(root)) return;
  if (typeof flags === 'string' && /^[wa]/.test(flags)) return;
  const writes = typeof flags === 'number' && (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) !== 0;
  if (writes) return;
  const good = name === 'openSync' && typeof flags === 'number' && (flags & needed) === needed;
  inside = true;
  append(${JSON.stringify(log)}, (good ? 'ok ' : 'BAD ' + name + ' ') + path.resolve(file).slice(root.length) + '\\n');
  inside = false;
};
const wrap = (target, name) => {
  const real = target[name];
  target[name] = function (file, flags, ...rest) { look(name, file, flags); return real.call(this, file, flags, ...rest); };
};
for (const n of ['openSync', 'open', 'readFileSync', 'readFile', 'createReadStream']) wrap(fs, n);
for (const n of ['open', 'readFile']) wrap(fs.promises, n);
syncBuiltinESMExports();
`;

describe('every project file the checker reads is opened by the shared reader (#project-file)', () => {
  it('no built-in opens a file of the project in any other way', async () => {
    const copy = copyDistAlone();
    const project = fixtureProject();
    const put = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
      fs.writeFileSync(path.join(project, rel), text);
    };
    // one of each kind of file a check or a reindex reads
    put('.gitignore', 'dist\n');
    put('package.json', '{"name":"fixture"}\n');
    put('sub/portal.yaml', "version: '1.0'\ngates:\n  ^sub-valid:\n    description: g\n");
    put('.paradigm/flows.yaml', "flows:\n  yaml-flow:\n    steps:\n      - type: gate\n        symbol: ^cart-valid\n");
    put('.paradigm/migrate.yaml', "version: '1.0'\n");
    put('.paradigm/protocols/p.protocol', 'id: P-one\nname: one\ndescription: d\ntrigger: [one]\nsteps: []\n');
    put('.paradigm/personas/one.persona', 'id: one\nname: One\ntrigger: { type: root }\njourney: []\n');
    put('.paradigm/notebooks/builder/nb-one.yaml', 'id: nb-one\nconcept: one\nsnippet: s\n');
    put('.paradigm/lore/entries/2026-01-01/L-1.lore', 'id: L-1\ntitle: t\nsymbols_touched: ["~alpha"]\n');
    put('.paradigm/university/content/notes/N-one.md', '---\nid: N-one\ntitle: One\ntype: note\n---\nbody\n');
    put('.paradigm/university/content/quizzes/Q-one.yaml', 'id: Q-one\ntitle: Q\nquestions: []\n');
    put('.paradigm/university/content/paths/LP-one.yaml', 'id: LP-one\ntitle: LP\nsteps: []\n');
    await rebuildStaticFiles(project, undefined, { machineHome: false });

    const log = path.join(tmp('loop-checks-reads-'), 'reads.txt');
    const seen = new Set<string>();
    for (const [name, args] of [
      ['paradigm.reindex', {}], ['paradigm.flow-check', {}], ['paradigm.purpose-validate', {}], ['paradigm.drift', {}],
      ['paradigm.ripple', { symbol: '~alpha' }], ['paradigm.flow-affected', { symbol: '^cart-valid' }],
    ] as Array<[string, object]>) {
      fs.writeFileSync(log, '');
      const pre = path.join(tmp('loop-checks-preload-'), 'preload.mjs');
      fs.writeFileSync(pre, WATCH_READS(log));
      const r = spawnSync(process.execPath, ['--import', pathToFileURL(pre).href, path.join(copy, 'loop-checks.mjs'), 'loop', 'builtin', name, '--json', '--args', JSON.stringify(args)],
        { cwd: project, env: {}, encoding: 'utf8', timeout: 60_000 });
      expect(r.status, `${name}: ${r.stdout.slice(0, 400)}`).toBeLessThan(2);
      const reads = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
      expect(reads.filter((l) => l.startsWith('BAD')), name).toEqual([]);
      for (const l of reads) seen.add(l.slice(3));
    }
    // the watch saw the reads: an empty log would prove nothing
    for (const rel of ['.purpose', 'portal.yaml', 'sub/portal.yaml', 'src/a.ts', '.gitignore', '.paradigm/config.yaml', '.paradigm/flows.yaml', '.paradigm/aspect-graph.db',
      '.paradigm/university/content/notes/N-one.md', '.paradigm/university/content/quizzes/Q-one.yaml', '.paradigm/university/content/paths/LP-one.yaml', '.paradigm/protocols/p.protocol', '.paradigm/lore/entries/2026-01-01/L-1.lore']) {
      expect([...seen], rel).toContain(rel);
    }
  }, 300_000);
});

describe('the build', () => {
  it('the manifest is the one the checker is built with: schema, version, every file hashed, the trial mark', () => {
    expect(verifyLoopChecks(BUILT, { trial: true })).toEqual({ ok: true, problems: [] });
    const manifest = JSON.parse(fs.readFileSync(path.join(BUILT, 'manifest.json'), 'utf8'));
    expect(manifest.schema).toBe(LOOP_CHECKS_SCHEMA);
    expect(manifest.trial).toBe(true);
    expect(manifest.version).toBe(JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version);
    expect(manifest.files.map((f: { relativePath: string }) => f.relativePath)).toEqual(['THIRD_PARTY_NOTICES', 'loop-checks.mjs', 'sql-wasm.wasm']);
    expect(manifest.packages.length).toBeGreaterThan(0);
    for (const p of manifest.packages) expect(p.license).toBeTruthy();
  });

  it('a trial copy is refused unless the caller asks for one', () => {
    const verdict = verifyLoopChecks(BUILT);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join('\n')).toContain('trial copy');
  });

  it('the same sources give the same bytes', async () => {
    const a = tmp('loop-checks-det-a-');
    const b = tmp('loop-checks-det-b-');
    await buildLoopChecks({ outDir: a, trial: true });
    await buildLoopChecks({ outDir: b, trial: true });
    expect(sha(path.join(a, 'loop-checks.mjs'))).toBe(sha(path.join(b, 'loop-checks.mjs')));
    expect(sha(path.join(a, 'manifest.json'))).toBe(sha(path.join(b, 'manifest.json')));
    expect(sha(path.join(a, 'THIRD_PARTY_NOTICES'))).toBe(sha(path.join(b, 'THIRD_PARTY_NOTICES')));
  }, 300_000);

  it('bundles the workspace packages from their src, never from a dist (B2)', async () => {
    const report = await buildLoopChecksReport({ outDir: tmp('loop-checks-src-'), trial: true });
    expect(report.inputs.some((i) => /premise\/core\/src\//.test(i))).toBe(true);
    expect(report.inputs.filter((i) => /\/dist\//.test(i) && /(premise|purpose|portal)\//.test(i))).toEqual([]);
    const premise = report.manifest.packages.find((p: { name: string }) => p.name === '@a-company/premise-core');
    expect(premise?.lockKey).toBe('packages/premise/core');
  }, 300_000);

  it('names a file that the build would read from outside this checkout, unless it is a trial build (B2)', () => {
    expect(realPathProblem('/somewhere/else/x.js', REPO, { trial: false })).toMatch(/leaves the repository/);
    expect(realPathProblem('/somewhere/else/x.js', REPO, { trial: true })).toBeNull();
    expect(realPathProblem(path.join(REPO, 'node_modules', 'zod', 'index.js'), REPO, { trial: false })).toBeNull();
  });

  it('fails on an esbuild warning or on an import that is not a Node built-in (I6)', () => {
    expect(bundleOutputProblems({ warnings: [{ text: 'Could not resolve "x"' }], externals: [] })).toEqual([expect.stringContaining('Could not resolve')]);
    expect(bundleOutputProblems({ warnings: [], externals: [{ path: 'fs' }, { path: 'node:path' }] })).toEqual([]);
    expect(bundleOutputProblems({ warnings: [], externals: [{ path: '../utils/aspect-suggest.js' }] })).toEqual([expect.stringContaining('aspect-suggest')]);
  });

  it('the real build has no import but Node built-ins, so the aspect-suggest module is stubbed (I6)', async () => {
    const out = tmp('loop-checks-ext-');
    const report = await buildLoopChecksReport({ outDir: out, trial: true });
    expect(report.externals.filter((e: { path: string }) => !isBuiltin(e.path))).toEqual([]);
    expect(report.externals.map((e: { path: string }) => e.path)).not.toContain('../utils/aspect-suggest.js');
    // the written file itself, not only what the build says about it
    const written = await writtenImports(path.join(out, 'loop-checks.mjs'));
    expect(written.length).toBeGreaterThan(0);
    expect(written.filter((e: { path: string }) => !isBuiltin(e.path))).toEqual([]);
  }, 300_000);

  it('an import whose path is held in a variable is found in the written file (I6)', async () => {
    const dir = tmp('loop-checks-held-');
    const file = path.join(dir, 'held.mjs');
    fs.writeFileSync(file, "import 'node:fs';const a=async()=>await import(\"../utils/elsewhere.js\");export{a};\n");
    expect((await writtenImports(file)).map((e: { path: string }) => e.path).sort()).toEqual(['../utils/elsewhere.js', 'node:fs']);
  });
});

describe('a changed file no longer matches the manifest', () => {
  it('one changed byte in the checker is named, and the folder fails verification', () => {
    const copy = copyDistAlone();
    expect(verifyLoopChecks(copy, { trial: true }).ok).toBe(true);
    const target = path.join(copy, 'loop-checks.mjs');
    fs.appendFileSync(target, '\n');
    const verdict = verifyLoopChecks(copy, { trial: true });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join('\n')).toContain('loop-checks.mjs does not match');
  });

  it('a file added to the folder is not in the manifest and fails verification', () => {
    const copy = copyDistAlone();
    fs.writeFileSync(path.join(copy, 'extra.mjs'), 'export {};\n');
    const verdict = verifyLoopChecks(copy, { trial: true });
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join('\n')).toContain('extra.mjs is not in the manifest');
  });
});

describe('the environment variables that steer where a check reads or writes are cleared before it loads', () => {
  it('a reindex whose environment points the import scan outside the project writes it inside the project', () => {
    const copy = copyDistAlone();
    const project = fixtureProject();
    const outside = path.join(tmp('loop-checks-steer-'), 'steered-import-edges.json');
    const argv = [path.join(copy, 'loop-checks.mjs'), 'loop', 'builtin', 'paradigm.reindex', '--json'];
    const r = spawnSync(process.execPath, argv, { cwd: project, env: { PARADIGM_IMPORT_EDGES_FILE: outside }, encoding: 'utf8', timeout: 120_000 });
    expect(r.status).toBe(0);
    expect(fs.existsSync(outside)).toBe(false);
    expect(fs.existsSync(path.join(project, '.paradigm', 'import-edges.json'))).toBe(true);
  });

  it('the built checker names every variable it clears in the first line of its script', () => {
    const head = fs.readFileSync(path.join(BUILT, 'loop-checks.mjs'), 'utf8').split('\n').slice(0, 3).join('\n');
    for (const key of ['HOME', 'XDG_STATE_HOME', 'PARADIGM_LEARNING_HOME', 'PARADIGM_IMPORT_EDGES_FILE']) {
      expect(head).toContain(`'${key}'`);
    }
  });
});

describe('the built checker judges a copy of a project where the copy is (N1)', () => {
  /** A project whose aspect is defined in packages/x/.purpose and anchored relative to it, with its baselines recorded. */
  async function nestedProject(): Promise<string> {
    const root = tmp('loop-checks-nested-');
    fs.mkdirSync(path.join(root, 'packages', 'x', 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'packages', 'x', '.purpose'), 'name: nested\naspects:\n  ~gamma:\n    description: gamma\n    anchors:\n      - src/a.ts:1-2\n');
    fs.writeFileSync(path.join(root, 'packages', 'x', 'src', 'a.ts'), 'const a = 1;\nconst b = 2;\nconst c = 3;\n');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    return root;
  }

  it('an edit in the copy exits 1 with the copy\'s anchor modified, not judged against the original folder', async () => {
    const original = await nestedProject();
    const copy = tmp('loop-checks-copy-');
    fs.cpSync(original, copy, { recursive: true });
    fs.writeFileSync(path.join(copy, 'packages', 'x', 'src', 'a.ts'), 'const a = 9;\nconst b = 9;\nconst c = 3;\n');
    const drift = runBuiltin(copyDistAlone(), copy, 'paradigm.drift');
    expect(drift).toMatchObject({ status: 1, json: { builtin: 'paradigm.drift', ok: false, failed: 1 } });
  });

  it('an unedited copy still passes after the original folder is deleted', async () => {
    const original = await nestedProject();
    const copy = tmp('loop-checks-copy-');
    fs.cpSync(original, copy, { recursive: true });
    fs.rmSync(original, { recursive: true, force: true });
    const drift = runBuiltin(copyDistAlone(), copy, 'paradigm.drift');
    expect(drift).toMatchObject({ status: 0, json: { builtin: 'paradigm.drift', ok: true, passed: 1, failed: 0 } });
  });
});
