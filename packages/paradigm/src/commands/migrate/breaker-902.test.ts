/**
 * #migration-runner, #refactor-command: what the 9.0.2 tests of migrate and
 * refactor do not hold: the real entry from source, in temporary repositories.
 */
// @covers #migration-runner:round-trip seen file
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedAgainst, hookStateRows } from '../refactor/index.js';
import { buildAssessment } from '../../../../paradigm-mcp/src/utils/assessment.js';
import { readMigrateStatusCache } from '../../../../paradigm-mcp/src/utils/migrate-state.js';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TSX = path.resolve(PKG, '..', '..', 'node_modules', '.bin', 'tsx');
const AT = '@';
let base: string;
let root: string;
let home: string;
let saved: string | undefined;

const write = (rel: string, content: string, dir = root): void => {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd: root, encoding: 'utf8' }).trim();
const cli = (args: string[], cwd = root): { status: number | null; text: string } => {
  const r = spawnSync(TSX, [path.join(PKG, 'src', 'index.ts'), ...args], {
    cwd, encoding: 'utf8', timeout: 55_000, input: '',
    env: { ...process.env, HOME: home, USERPROFILE: home, XDG_STATE_HOME: path.join(home, 'state'), PARADIGM_LEARNING_HOME: path.join(home, 'learning'), NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  return { status: r.status, text: `${r.stdout}${r.stderr}`.replace(/\u001b\[[0-9;]*m/g, '') };
};
/** Every file below a folder with its bytes, the git folder aside. */
const tree = (dir: string): string[] => {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(`${path.relative(dir, p)}=${fs.readFileSync(p, 'latin1')}`);
    }
  };
  walk(dir);
  return out.sort();
};

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-breaker-')));
  root = path.join(base, 'proj');
  home = path.join(base, 'home');
  fs.mkdirSync(home, { recursive: true });
  saved = process.env.HOME;
  process.env.HOME = home;
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
  write('.purpose', 'name: fixture\ncomponents:\n  cart:\n    description: The cart.\n    path: src/cart.ts\n');
  write('src/cart.ts', 'export const cart = 1;\n');
  git('init', '-q');
});
afterEach(() => {
  if (saved === undefined) delete process.env.HOME;
  else process.env.HOME = saved;
  fs.rmSync(base, { recursive: true, force: true });
});

describe('migrate from the real entry', () => {
  it('a dry run writes nothing in the project or the home, in a repository with no commits', () => {
    const before = [tree(root), tree(home)];
    const r = cli(['migrate', '--dry-run']);
    expect(r.status, r.text).toBe(0);
    expect(r.text).toContain('Follow-ups after the steps');
    expect([tree(root), tree(home)]).toEqual(before);
  }, 60_000);

  it('a corrupt status cache is replaced by a filtered refresh with the unfiltered count, and a reindex removes it', () => {
    write('.paradigm/.migrate-status', '\u0000 not a cache');
    const s = cli(['migrate', '--status', '--json']);
    const pending = (JSON.parse(s.text) as { pending: number }).pending;
    expect(pending).toBeGreaterThan(1);
    const r = cli(['migrate', '--refresh-status', '--only', 'reindex']);
    expect(r.status, r.text).toBe(0);
    expect(readMigrateStatusCache(root)?.pending).toBe(pending);
    expect(cli(['reindex', '--quiet']).status).toBe(0);
    expect(fs.existsSync(path.join(root, '.paradigm', '.migrate-status'))).toBe(false);
  }, 60_000);

  it('an apply limited to one step leaves the cache equal to what --status then counts', () => {
    git('add', '-A'); git('commit', '-qm', 'base'); git('checkout', '-q', '--detach');
    const r = cli(['migrate', '--apply', '--only', 'reindex', '--allow-dirty']);
    const s = JSON.parse(cli(['migrate', '--status', '--json']).text) as { pending: number };
    expect(s.pending).toBeGreaterThan(0);
    expect(readMigrateStatusCache(root)?.pending, r.text).toBe(s.pending);
  }, 60_000);
});

describe('refactor quick', () => {
  const plugin = (entry: object): void => write('.claude/plugins/installed_plugins.json', JSON.stringify({ plugins: { 'paradigm@ascend42': [entry] } }), home);
  const enable = (file: string, dir: string, on: boolean): void => write(file, JSON.stringify({ enabledPlugins: { 'paradigm@ascend42': on } }), dir);

  it('a plugin installed at local scope for this project and enabled in settings.local.json provides the hooks', async () => {
    plugin({ scope: 'local', projectPath: root, version: '9.0.2' });
    enable('.claude/settings.local.json', root, true);
    expect((await hookStateRows(root))[0]).toMatchObject({ status: 'ok' });
  });

  it('a local or project install of another project does not count, and local settings win over user ones', async () => {
    plugin({ scope: 'project', projectPath: path.join(base, 'other'), version: '9.0.2' });
    enable('.claude/settings.json', home, true);
    expect((await hookStateRows(root))[0]).toMatchObject({ status: 'missing' });
    plugin({ scope: 'user', version: '9.0.2' });
    enable('.claude/settings.local.json', root, false);
    expect((await hookStateRows(root))[0]).toMatchObject({ status: 'missing' });
  });

  it('session logs are left out when the project is a subfolder, and a file name with a space or an accent is counted', () => {
    const top = root;
    root = path.join(top, 'pkg app');
    write('.paradigm/config.yaml', 'version: "2.0"\nproject: sub\n');
    write('.paradigm/events/stream.jsonl', '{}\n');
    write('src/my caf\u00e9.ts', 'export {};\n');
    git('add', '-A'); git('commit', '-qm', 'base'); git('branch', '-M', 'main'); git('checkout', '-qb', 'work');
    write('.paradigm/events/stream.jsonl', '{}\n{}\n');
    write('src/my caf\u00e9.ts', 'export const x = 1;\n');
    expect(changedAgainst(root, 'main')).toMatchObject({ files: ['src/my caf\u00e9.ts'] });
  });

  it('an invalid tag is gone when its test is deleted and still tracked', async () => {
    write('tests/bad.test.ts', `// ${AT}covers nonsense\nit('x', () => {});\n`);
    git('add', '-A'); git('commit', '-qm', 'base');
    expect(cli(['reindex', '--quiet']).status).toBe(0);
    expect(JSON.stringify(await buildAssessment(root))).toContain('bad.test.ts');
    fs.rmSync(path.join(root, 'tests/bad.test.ts'));
    expect(JSON.stringify(await buildAssessment(root))).not.toContain('bad.test.ts');
  }, 60_000);
});
