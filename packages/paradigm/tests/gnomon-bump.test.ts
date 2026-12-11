/**
 * #gnomon-bump (scripts/gnomon-bump.mjs): `npm run gnomon:bump <v>` moves paradigm's exact @a-company/gnomon pin in
 * both package.json files, and refuses a non-exact version, one not on npm, or a tarball without launcher/launch.js.
 * npm is injected: these tests never reach the network or the real package-lock.json.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain .mjs script, no declarations
import * as bump from '../../../scripts/gnomon-bump.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const PJ = (pin = '8.2.5') => `{\n  "name": "@a-company/paradigm",\n  "dependencies": {\n    "@a-company/gnomon": "${pin}",\n    "chalk": "^5.0.0"\n  }\n}\n`;

function fakeRoot(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gnomon-bump-'));
  dirs.push(root);
  for (const f of bump.PIN_FILES as string[]) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), PJ());
  }
  return root;
}

const packJson = (version: string, files: string[]) => JSON.stringify({ '@a-company/gnomon': { name: '@a-company/gnomon', version, files: files.map((p) => ({ path: p, size: 1, mode: 420 })) } });

/** A fake npm: `view` answers from `published`, `pack` lists `files`, `install` returns `installStatus`. */
function fakeNpm({ published = ['8.2.6'], files = ['package.json', 'launcher/launch.js'], installStatus = 0, viewError = false } = {}) {
  const calls: string[][] = [];
  const run = (args: string[]) => {
    calls.push(args);
    const v = String(args[1] ?? '').split('@').pop() as string;
    if (args[0] === 'view') {
      if (viewError) return { status: 1, stdout: '', stderr: 'npm error code ETIMEDOUT' };
      return published.includes(v) ? { status: 0, stdout: JSON.stringify(v), stderr: '' } : { status: 1, stdout: '', stderr: 'npm error code E404' };
    }
    if (args[0] === 'pack') return { status: 0, stdout: packJson(v, files), stderr: '' };
    if (args[0] === 'install') return { status: installStatus, stdout: '', stderr: installStatus ? 'npm error boom' : '' };
    throw new Error(`unexpected npm ${args.join(' ')}`);
  };
  return { run, calls };
}

describe('gnomon-bump: pure parts', () => {
  it('parseArgs takes exactly one exact semver version', () => {
    expect(bump.parseArgs(['8.2.6'])).toEqual({ version: '8.2.6' });
    expect(bump.parseArgs(['9.0.0-rc.1'])).toEqual({ version: '9.0.0-rc.1' });
    for (const bad of [[], ['8.2.6', '8.2.7'], ['^8.2.6'], ['~8.2.6'], ['v8.2.6'], ['latest'], ['8.2'], ['8.2.x']]) {
      expect(bump.parseArgs(bad).error, bad.join(' ')).toBeTruthy();
    }
  });

  it('setPin changes only the gnomon pin and keeps the formatting', () => {
    expect(bump.setPin(PJ('8.2.5'), '8.2.6')).toBe(PJ('8.2.6'));
  });

  it('setPin refuses a file that does not name gnomon exactly once as a dependency', () => {
    expect(() => bump.setPin('{\n  "dependencies": {}\n}\n', '8.2.6')).toThrow(/0 times/);
    const twice = '{"dependencies":{"@a-company/gnomon":"8.2.5"},"devDependencies":{"@a-company/gnomon":"8.2.5"}}';
    expect(() => bump.setPin(twice, '8.2.6')).toThrow(/2 times/);
    expect(() => bump.setPin('{"devDependencies":{"@a-company/gnomon":"8.2.5"}}', '8.2.6')).toThrow(/not a dependency/);
  });

  it('packProblems wants that package, that version, and launcher/launch.js (array or keyed form)', () => {
    expect(bump.packProblems(packJson('8.2.6', ['launcher/launch.js']), '8.2.6')).toEqual([]);
    expect(bump.packProblems([{ name: '@a-company/gnomon', version: '8.2.6', files: [{ path: 'package/launcher/launch.js' }] }], '8.2.6')).toEqual([]);
    expect(bump.packProblems(packJson('8.2.6', ['launcher/gnomon-app.js']), '8.2.6')[0]).toContain('no launcher/launch.js');
    expect(bump.packProblems(packJson('8.2.5', ['launcher/launch.js']), '8.2.6')[0]).toContain('not 8.2.6');
    expect(bump.packProblems('not json', '8.2.6')[0]).toContain('no JSON');
    expect(bump.packProblems('{}', '8.2.6')[0]).toContain('no @a-company/gnomon tarball');
  });

  it('PIN_FILES are the two package.json files that pin gnomon in this checkout', () => {
    for (const f of bump.PIN_FILES as string[]) {
      const pj = JSON.parse(readFileSync(path.join(REPO, f), 'utf8'));
      expect(pj.dependencies['@a-company/gnomon'], f).toMatch(/^\d+\.\d+\.\d+$/);
    }
    expect(JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).scripts['gnomon:bump']).toBe('node scripts/gnomon-bump.mjs');
  });
});

describe('gnomon-bump: main (npm injected)', () => {
  it('writes both pins, then updates the lock', () => {
    const root = fakeRoot();
    const npm = fakeNpm();
    let msg = '';
    expect(bump.main(['8.2.6'], { root, run: npm.run, write: (s: string) => (msg += s) })).toBe(0);
    for (const f of bump.PIN_FILES as string[]) expect(readFileSync(path.join(root, f), 'utf8')).toBe(PJ('8.2.6'));
    expect(npm.calls.map((c) => c[0])).toEqual(['view', 'pack', 'install']);
    expect(npm.calls[2]).toEqual(['install', '--package-lock-only', '--ignore-scripts']);
    expect(msg).toContain('package-lock.json updated');
  });

  const refused = (argv: string[], opts: Parameters<typeof fakeNpm>[0], reason: RegExp) => {
    const root = fakeRoot();
    const npm = fakeNpm(opts);
    let msg = '';
    expect(bump.main(argv, { root, run: npm.run, write: (s: string) => (msg += s) })).toBe(1);
    expect(msg).toMatch(/^gnomon:bump: refused: /);
    expect(msg.trim().split('\n')).toHaveLength(1);
    expect(msg).toMatch(reason);
    for (const f of bump.PIN_FILES as string[]) expect(readFileSync(path.join(root, f), 'utf8')).toBe(PJ('8.2.5'));
    expect(npm.calls.some((c) => c[0] === 'install')).toBe(false);
  };

  it('refuses a version that is not exact, before asking npm', () => refused(['^8.2.6'], {}, /not an exact version/));
  it('refuses a version not on npm', () => refused(['8.2.7'], {}, /8\.2\.7 is not on npm/));
  it('refuses when the registry cannot be read (fail closed)', () => refused(['8.2.6'], { viewError: true }, /cannot confirm/));
  it('refuses a tarball without launcher/launch.js', () => refused(['8.2.6'], { files: ['package.json', 'dist/cli/gnomon.js'] }, /no launcher\/launch\.js/));

  it('reports a failed lock update (pins written) with exit 1', () => {
    const root = fakeRoot();
    let msg = '';
    expect(bump.main(['8.2.6'], { root, run: fakeNpm({ installStatus: 1 }).run, write: (s: string) => (msg += s) })).toBe(1);
    expect(msg).toContain('updating package-lock.json failed');
  });
});
