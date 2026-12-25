// @covers #loop-checks-bundle:standalone
/**
 * The Gnomon built-in checker (dist/loop-checks): the folder runs alone, with no node_modules above it and an empty
 * environment, and a changed file no longer matches its manifest.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { buildLoopChecks, verifyLoopChecks, LOOP_CHECKS_OUT, LOOP_CHECKS_SCHEMA } from '../../scripts/loop-checks-bundle.mjs';

const dirs: string[] = [];
const tmp = (prefix: string): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
};

/** A small project the built-ins can read: one aspect with an anchor, one flow, a portal and a config. */
function fixtureProject(): string {
  const root = tmp('loop-checks-fixture-');
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), "version: '1.0'\nproject: fixture\n");
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const a = 1;\nconst b = 2;\n');
  fs.writeFileSync(path.join(root, 'portal.yaml'), 'gates:\n  ^cart-valid:\n    description: the cart is valid\n');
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
function copyDistAlone(): string {
  const dest = tmp('loop-checks-alone-');
  for (const n of fs.readdirSync(LOOP_CHECKS_OUT)) {
    fs.copyFileSync(path.join(LOOP_CHECKS_OUT, n), path.join(dest, n));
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
  return { status: r.status, json, stderr: r.stderr };
}

beforeAll(async () => {
  await buildLoopChecks();
}, 300_000);

afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

describe('dist/loop-checks runs alone', () => {
  it('runs every built-in in an empty folder against a fixture, with an empty environment, and gives each a real verdict', () => {
    const copy = copyDistAlone();
    // no node_modules anywhere above the copy
    for (let d = copy; ; d = path.dirname(d)) {
      expect(fs.existsSync(path.join(d, 'node_modules'))).toBe(false);
      if (path.dirname(d) === d) break;
    }
    const project = fixtureProject();

    const reindex = runBuiltin(copy, project, 'paradigm.reindex');
    expect(reindex.status).not.toBe(2);
    expect(reindex.json).toMatchObject({ builtin: 'paradigm.reindex', result: { success: true } });
    expect(fs.existsSync(path.join(project, '.paradigm', 'aspect-graph.db'))).toBe(true);

    const purpose = runBuiltin(copy, project, 'paradigm.purpose-validate');
    expect(purpose).toMatchObject({ status: 0, json: { builtin: 'paradigm.purpose-validate', ok: true } });

    const flows = runBuiltin(copy, project, 'paradigm.flow-check');
    expect(JSON.stringify(flows.json)).toContain('$checkout-flow');
    expect([0, 1]).toContain(flows.status);

    const affected = runBuiltin(copy, project, 'paradigm.flow-affected', { symbol: '^cart-valid' });
    expect(affected).toMatchObject({ status: 0, json: { builtin: 'paradigm.flow-affected', ok: true } });

    const ripple = runBuiltin(copy, project, 'paradigm.ripple', { symbol: '~alpha' });
    expect([0, 1, 2]).toContain(ripple.status);
    expect(ripple.json).toMatchObject({ builtin: 'paradigm.ripple' });

    // no drift baseline has been recorded in this folder, so the checker says so: exit 2, never a pass
    const drift = runBuiltin(copy, project, 'paradigm.drift');
    expect(drift).toMatchObject({ status: 2, json: { builtin: 'paradigm.drift', ok: false, passed: 0, failed: 0 } });
    expect(String(drift.json?.error)).toContain('baseline');

    // git.clean is not part of the checker
    const git = runBuiltin(copy, project, 'git.clean');
    expect(git).toMatchObject({ status: 2, json: { builtin: 'git.clean', ok: false } });
    expect(String(git.json?.error)).toContain('Gnomon runs git itself');
  }, 300_000);

  it('a project with no Paradigm files gets the plain reason, exit 2', () => {
    const copy = copyDistAlone();
    const empty = tmp('loop-checks-empty-');
    const r = runBuiltin(copy, empty, 'paradigm.purpose-validate');
    expect(r).toMatchObject({ status: 2, json: { ok: false, error: 'This project has no Paradigm files, so this check has nothing to look at.' } });
  }, 120_000);

  it('the manifest is the one the checker is built with: schema, version, every file hashed, nothing unlisted', () => {
    const verdict = verifyLoopChecks(LOOP_CHECKS_OUT);
    expect(verdict).toEqual({ ok: true, problems: [] });
    const manifest = JSON.parse(fs.readFileSync(path.join(LOOP_CHECKS_OUT, 'manifest.json'), 'utf8'));
    expect(manifest.schema).toBe(LOOP_CHECKS_SCHEMA);
    expect(manifest.version).toBe(JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'package.json'), 'utf8')).version);
    expect(manifest.files.map((f: { relativePath: string }) => f.relativePath)).toEqual(['THIRD_PARTY_NOTICES', 'loop-checks.mjs', 'sql-wasm.wasm']);
    expect(manifest.packages.length).toBeGreaterThan(0);
    for (const p of manifest.packages) expect(p.license).toBeTruthy();
  });
});

describe('a changed file no longer matches the manifest', () => {
  it('one changed byte in the checker is named, and the folder fails verification', () => {
    const copy = copyDistAlone();
    expect(verifyLoopChecks(copy).ok).toBe(true);
    const target = path.join(copy, 'loop-checks.mjs');
    fs.appendFileSync(target, '\n');
    const verdict = verifyLoopChecks(copy);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join('\n')).toContain('loop-checks.mjs does not match');
  });

  it('a file added to the folder is not in the manifest and fails verification', () => {
    const copy = copyDistAlone();
    fs.writeFileSync(path.join(copy, 'extra.mjs'), 'export {};\n');
    const verdict = verifyLoopChecks(copy);
    expect(verdict.ok).toBe(false);
    expect(verdict.problems.join('\n')).toContain('extra.mjs is not in the manifest');
  });
});
