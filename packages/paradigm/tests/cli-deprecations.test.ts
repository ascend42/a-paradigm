/**
 * 8.3.0 CLI cleanup: removed commands are gone (commander reports an unknown
 * command), and the deprecated `index` and `setup` warn, then still work.
 *
 * Runs the source entry through tsx rather than dist/index.js: another test in
 * this suite rebuilds dist (tsup --clean), so the bundle can vanish mid-run.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.resolve(here, '..', 'src', 'index.ts');

function cli(args: string[], cwd?: string) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    cwd: cwd ?? here,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    timeout: 60_000,
  });
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

const tmps: string[] = [];
function tmpDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmps.push(d);
  return d;
}
afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

describe('removed commands (8.3.0)', () => {
  const removed = ['cursorrules', 'upgrade', 'sync-llms', 'probe', 'constellation', 'const', 'beacon', 'echo', 'thread'];
  for (const name of removed) {
    it(`\`paradigm ${name}\` is an unknown command`, () => {
      const r = cli([name]);
      expect(r.status).not.toBe(0);
      expect(r.out).toContain(`unknown command '${name}'`);
    });
  }

  it('the `paradigm util <x>` forms stay', () => {
    const r = cli(['util', '--help']);
    expect(r.status).toBe(0);
    for (const sub of ['beacon', 'constellation', 'echo', 'sync-llms', 'thread', 'probe']) {
      expect(r.out).toContain(sub);
    }
  });

  it('top-level help no longer lists the removed commands', () => {
    const r = cli(['--help']);
    expect(r.status).toBe(0);
    const names = r.out
      .split('\n')
      .filter((l) => /^ {2}[a-z]/.test(l))
      .map((l) => l.trim().split(/[\s|]/)[0]);
    for (const name of ['cursorrules', 'upgrade', 'sync-llms', 'probe', 'constellation', 'beacon', 'echo', 'thread']) {
      expect(names).not.toContain(name);
    }
    expect(names).toContain('reindex');
    expect(names).toContain('util');
  });
});

describe('deprecated commands warn and still work (8.3.0)', () => {
  it('`paradigm index` warns, then runs reindex and writes the scan (probe) index', () => {
    const root = tmpDir('paradigm-index-alias-');
    fs.mkdirSync(path.join(root, '.paradigm'));
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: demo\n', 'utf8');
    fs.writeFileSync(
      path.join(root, '.purpose'),
      'version: 2.0.0\ndescription: Demo\ncomponents:\n  ledger-writer:\n    description: Writes the ledger\n',
      'utf8',
    );
    const r = cli(['index', root]);
    expect(r.status).toBe(0);
    expect(r.out).toContain('`paradigm index` is deprecated. Use `paradigm reindex` instead.');
    expect(r.out).toContain('Symbol index rebuilt');
    expect(fs.existsSync(path.join(root, '.paradigm', 'scan-index.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm', 'navigator.yaml'))).toBe(true);
  });

  it('`paradigm index --json` keeps the JSON parseable (no warning line)', () => {
    const root = tmpDir('paradigm-index-json-');
    fs.mkdirSync(path.join(root, '.paradigm'));
    const r = spawnSync(process.execPath, ['--import', 'tsx', entry, 'index', root, '--json'], { encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).success).toBe(true);
  });

  it('`paradigm setup --yes` warns toward shift, still runs, and writes no .cursorrules', () => {
    const root = tmpDir('paradigm-setup-');
    const r = cli(['setup', root, '--yes']);
    expect(r.status).toBe(0);
    expect(r.out).toContain('`paradigm setup` is deprecated');
    expect(r.out).toContain('paradigm shift');
    expect(fs.existsSync(path.join(root, '.paradigm'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.cursorrules'))).toBe(false);
    expect(r.out).not.toContain('paradigm cursorrules');
  });
});
