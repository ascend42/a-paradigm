// @covers #refactor-command:round-trip seen output
// `paradigm refactor quick` prints the assessment and writes nothing; a form
// that cannot run is refused with one plain line and a non-zero exit. The
// depths that write are in run.test.ts. The command function is called
// directly (behind cli:refactor); the real entry is proven in
// src/__tests__/readonly-commands.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { changedAgainst, hookStateRows, refactorCommand } from './index.js';
import { mapCommand } from '../internal/map.js';
import { SHELL_TEST_TIMEOUT } from '../../test-shell-utils.js';
import { REFACTOR_DEFINITION } from '../../../../paradigm-mcp/src/utils/assessment.js';

const AT = '@';
let root = '';
let printed: string[] = [];

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
/** Every file under the root (the git folder aside) with its bytes and mtime. */
function snapshot(): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        out.push(`${p}/ ${fs.statSync(p).mtimeMs}`);
        walk(p);
      } else out.push(`${p} ${fs.statSync(p).mtimeMs} ${fs.readFileSync(p, 'latin1')}`);
    }
  };
  walk(root);
  return out.sort().join('\n');
}
const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd: root, encoding: 'utf8' }).trim();
const text = (): string => printed.join('').replace(/\u001b\[[0-9;]*m/g, '');

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-cmd-')));
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
  write('.purpose', 'name: fixture\ncomponents:\n  cart:\n    description: The cart.\n    path: src/cart.ts\n  orders:\n    description: Orders.\n    path: src/orders.ts\nflows:\n  checkout:\n    description: A person pays.\n    steps: ["#cart"]\n');
  write('src/cart.ts', 'export const cart = 1;\n');
  write('src/orders.ts', 'export const orders = 1;\n');
  write('src/free.ts', 'export const free = 1;\n');
  write('tests/cart.test.ts', `import { cart } from '../src/cart';\n// ${AT}covers #cart:round-trip seen record\nit('stores', () => { cart; });\n`);
  printed = [];
  const capture = ((chunk: string | Uint8Array) => { printed.push(String(chunk)); return true; }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  process.exitCode = undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm refactor quick', () => {
  // @covers $paradigm-refactor:quick-writes-nothing behind cli:refactor
  it('prints the assessment of the project and writes nothing', async () => {
    const before = snapshot();
    await refactorCommand(['project', 'quick'], { root });
    expect(snapshot()).toBe(before);
    expect(process.exitCode).toBeUndefined();
    const lines = text().split('\n');
    expect(lines[0]).toMatch(/^paradigm refactor project \(quick\) {2}\d{4}-\d{2}-\d{2}$/);
    expect(lines[1]).toBe(REFACTOR_DEFINITION);
    expect(lines[2]).toBe('Read-only: nothing was written and no model was called. The map was built in memory.');
    expect(text()).toContain('LARGEST GAPS');
    expect(text()).toContain('obligations 3 | verifies 0, preserves 1, none-tagged 2');
    expect(text()).toContain('files       3 source files | 1 owned by no component');
    expect(text()).toContain('flows       1 | 0 have a situation');
    expect(text()).toContain('hooks       Claude Code hooks: not installed in this project');
    // not a git repository: said, not guessed
    expect(text()).toMatch(/- symbols changed on this branch: git has no ref `main` here/);
    expect(text()).toContain('A DEFAULT RUN WOULD');
    expect(text()).not.toMatch(/\b(covered|safe|complete)\b/i);
    expect(fs.existsSync(path.join(root, '.paradigm/map.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, '.paradigm/refactor'))).toBe(false);
  });

  it('--json is the data, with the same numbers', async () => {
    await refactorCommand(['quick'], { root, json: true });
    const a = JSON.parse(text());
    expect(a.scope).toEqual({ kind: 'project', label: 'project' });
    expect(a.obligations).toMatchObject({ total: 3, verifies: 0, preserves: 1, noneTagged: 2 });
    expect(a.ownership.files).toEqual({ total: 3, explicit: 2, derivedName: 0, folder: 1, noLedger: 0 });
    expect(a.worklist).toEqual({ 'flow-no-situation': 1, 'file-no-owner': 1 });
    expect(a.hooks.rows[0].name).toBe('Claude Code hooks');
  });

  it('takes a scope word, a path and a symbol, in either order', async () => {
    await refactorCommand(['quick', 'tests'], { root });
    expect(text().split('\n')[0]).toMatch(/^paradigm refactor tests \(quick\)/);
    expect(text()).not.toContain('files       ');
    printed = [];
    await refactorCommand(['src'], { root, plan: true });
    expect(text().split('\n')[0]).toMatch(/^paradigm refactor src \(quick\)/);
    expect(text()).toContain('Area: 3 source files, 2 symbols');
    printed = [];
    await refactorCommand(['#cart', 'quick'], { root });
    expect(text().split('\n')[0]).toMatch(/^paradigm refactor #cart \(quick\)/);
    expect(text()).toContain('Area: 1 source files, 2 symbols (#cart, $checkout), 1 test files beside or tagged to them.');
    expect(text()).toContain('NO TAGGED CHECK');
    expect(text()).toContain('  $checkout:steps');
    expect(process.exitCode).toBeUndefined();
  });

  it('lists what a branch changed against its base, from git, without touching the index', async () => {
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('branch', '-M', 'main');
    git('checkout', '-qb', 'work');
    write('src/orders.ts', 'export const orders = 2;\n');
    write('src/new.ts', 'export const added = 1;\n');
    const index = fs.readFileSync(path.join(root, '.git/index'));
    expect(changedAgainst(root, 'main')).toEqual({ base: 'main', files: ['src/orders.ts'] });
    expect(fs.readFileSync(path.join(root, '.git/index')).equals(index)).toBe(true);
    // Stale stat data (a file touched, same bytes) is what makes `git diff` rewrite the index: it must not.
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(path.join(root, 'src/cart.ts'), later, later);
    // ...and the touched file is not named: its bytes are the base's.
    expect(changedAgainst(root, 'main')).toEqual({ base: 'main', files: ['src/orders.ts'] });
    expect(fs.readFileSync(path.join(root, '.git/index')).equals(index)).toBe(true);
    // a deleted file is a change
    fs.rmSync(path.join(root, 'src/free.ts'));
    expect(changedAgainst(root, 'main')).toEqual({ base: 'main', files: ['src/free.ts', 'src/orders.ts'] });
    write('src/free.ts', 'export const free = 1;\n');
    await refactorCommand(['quick'], { root });
    expect(text()).toContain('this branch against main: 1 files changed, 1 symbols own them | 0 of 1 obligations tagged, 1 none-tagged; 0 changed source files nobody owns (counted: the commits since main and the tracked edits; untracked files and Paradigm session and generated state are left out)');
  }, SHELL_TEST_TIMEOUT);

  it('counts the commits since the base and the tracked edits; untracked files and Paradigm session or generated state are left out (9.0.1)', () => {
    git('init', '-q');
    write('.paradigm/events/hook-timings.jsonl', '{}\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('branch', '-M', 'main');
    git('checkout', '-qb', 'work');
    write('src/orders.ts', 'export const orders = 2;\n');
    git('add', 'src/orders.ts');
    git('commit', '-qm', 'orders');
    write('src/cart.ts', 'export const cart = 9;\n'); // a tracked edit, not committed
    write('src/new.ts', 'export const added = 1;\n'); // untracked
    write('.paradigm/events/hook-timings.jsonl', '{"ev":"x"}\n'); // tracked session state Paradigm ignores
    expect(changedAgainst(root, 'main')).toEqual({ base: 'main', files: ['src/cart.ts', 'src/orders.ts'] });
  }, SHELL_TEST_TIMEOUT);

  it('a tracked session log (.paradigm/events/stream.jsonl) and a real source file both changed: one change, not two', () => {
    git('init', '-q');
    write('.paradigm/events/stream.jsonl', '{"ev":"start"}\n');
    write('src/cart.ts', 'export const cart = 1;\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('branch', '-M', 'main');
    git('checkout', '-qb', 'work');
    write('.paradigm/events/stream.jsonl', '{"ev":"start"}\n{"ev":"more"}\n');
    write('src/cart.ts', 'export const cart = 2;\n');
    expect(changedAgainst(root, 'main')).toEqual({ base: 'main', files: ['src/cart.ts'] });
  }, SHELL_TEST_TIMEOUT);

  const refs: Array<[string, RegExp]> = [
    ['--upload-pack=touch /tmp/x', /not a plain ref name/],
    ['-n', /not a plain ref name/],
    ['main..other', /not a plain ref name/],
    ['main; rm -rf .', /not a plain ref name/],
    ['$(id)', /not a plain ref name/],
    ['', /not a plain ref name/],
    ['no-such-ref', /git has no ref `no-such-ref` here/],
  ];
  it.each(refs)('does not hand git the base %j', (base, message) => {
    const got = changedAgainst(root, base);
    expect('error' in got && got.error).toMatch(message);
  });
});

describe('paradigm refactor, what is refused', () => {
  const refused: Array<[string, string[], Record<string, boolean>, RegExp]> = [
    ['home deep', ['home', 'deep'], {}, /paradigm refactor home deep is reserved/],
    ['continue with no run', ['continue'], {}, /paradigm refactor continue: no run is recorded in this project\. Nothing was written\./],
    ['close with no run', ['close'], {}, /paradigm refactor close: no run is recorded in this project/],
    ['--private with --public', [], { private: true, public: true }, /Give --private or --public, not both/],
    ['a word nobody knows', ['everything', 'quick'], {}, /`everything` is not a scope word/],
    ['a path outside the project', ['../..', 'quick'], {}, /is not a scope word/],
    ['a symbol nobody declared', ['#ghost', 'quick'], {}, /#ghost is not a declared symbol here\. Nothing was written\./],
    ['a symbol nobody declared, at the default depth', ['#ghost'], {}, /#ghost is not a declared symbol here\. Nothing was written\./],
  ];
  it.each(refused)('%s exits non-zero with a plain line, not a stack, and writes nothing', async (_name, words, flags, message) => {
    const before = snapshot();
    await refactorCommand(words, { root, ...flags });
    expect(process.exitCode).toBe(1);
    expect(text()).toMatch(message);
    expect(text()).not.toMatch(/\n\s+at .+:\d+:\d+/);
    expect(text()).not.toContain('LARGEST GAPS');
    expect(snapshot()).toBe(before);
  });

  // @covers $paradigm-refactor:status-reads-only behind cli:refactor
  it('status with no run says so, names the two ways to start, and writes nothing', async () => {
    const before = snapshot();
    await refactorCommand(['status'], { root });
    expect(process.exitCode).toBeUndefined();
    expect(text()).toContain(REFACTOR_DEFINITION);
    expect(text()).toContain('No refactor run is recorded in this project.');
    expect(text()).toContain('paradigm refactor quick');
    expect(snapshot()).toBe(before);
  });
});

describe('hookStateRows', () => {
  const NOT_PROVIDED = 'not installed in this project (no enabled Paradigm plugin was found)';
  let home = '';
  let savedHome: string | undefined;

  beforeEach(() => {
    // os.homedir() reads HOME: a temp home keeps the real ~/.claude and ~/.paradigm out of the test.
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-hooks-home-'));
    savedHome = process.env.HOME;
    process.env.HOME = home;
  });

  afterEach(() => {
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    fs.rmSync(home, { recursive: true, force: true });
  });

  const installed = (scope: 'user' | 'project' = 'user'): void => {
    fs.mkdirSync(path.join(home, '.claude', 'plugins'), { recursive: true });
    const entry = scope === 'user' ? { scope: 'user', version: '9.0.0' } : { scope: 'project', projectPath: root, version: '9.0.0' };
    fs.writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'paradigm@ascend42': [entry] } }));
  };
  const settings = (file: string, enabled: boolean): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ enabledPlugins: { 'paradigm@ascend42': enabled } }));
  };

  it('says not installed, and not run, in a project with no hooks and no timing record', async () => {
    const rows = await hookStateRows(root);
    expect(rows[0]).toEqual({ name: 'Claude Code hooks', status: 'missing', message: NOT_PROVIDED });
    expect(rows.find((r) => r.name === 'Hook timings')?.message).toMatch(/^not run: /);
  });

  it('installed and enabled in the user settings: the row says the plugin provides them, with its version', async () => {
    installed();
    settings(path.join(home, '.claude', 'settings.json'), true);
    const rows = await hookStateRows(root);
    expect(rows[0]).toEqual({ name: 'Claude Code hooks', status: 'ok', message: 'the Paradigm plugin provides them (installed and enabled, 9.0.0)' });
  });

  it('installed but disabled: the row says nothing provides them', async () => {
    installed();
    settings(path.join(home, '.claude', 'settings.json'), false);
    expect((await hookStateRows(root))[0]).toEqual({ name: 'Claude Code hooks', status: 'missing', message: NOT_PROVIDED });
  });

  it('absent (no install record, enabled in settings): the row says nothing provides them', async () => {
    settings(path.join(home, '.claude', 'settings.json'), true);
    expect((await hookStateRows(root))[0]).toEqual({ name: 'Claude Code hooks', status: 'missing', message: NOT_PROVIDED });
  });

  it('unreadable settings: the enabled state is unknown and the row says nothing provides them', async () => {
    installed();
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{ not json');
    expect((await hookStateRows(root))[0]).toEqual({ name: 'Claude Code hooks', status: 'missing', message: NOT_PROVIDED });
  });

  it('enabled only at project level (.claude/settings.json) is not reported as missing', async () => {
    installed();
    settings(path.join(root, '.claude', 'settings.json'), true);
    expect((await hookStateRows(root))[0]).toEqual({ name: 'Claude Code hooks', status: 'ok', message: 'the Paradigm plugin provides them (installed and enabled, 9.0.0)' });
  });

  it('enabled only in .claude/settings.local.json is not reported as missing', async () => {
    installed('project');
    settings(path.join(root, '.claude', 'settings.local.json'), true);
    expect((await hookStateRows(root))[0]).toMatchObject({ status: 'ok' });
  });
});

describe('paradigm internal map --untagged', () => {
  it('lists a symbol, a path, and refuses what is not in the project', async () => {
    const before = snapshot();
    await mapCommand({ root, untagged: true, for: '#orders' });
    expect(text()).toContain('Untagged, from #orders: 1 symbol, 1 obligations, 1 with no tagged check, 0 tagged');
    expect(text()).toContain('  none-tagged  #orders:round-trip');
    expect(text()).toContain('  tests beside none found');
    printed = [];
    await mapCommand({ root, untagged: true, for: 'src', json: true });
    const list = JSON.parse(text());
    expect(list.from).toBe('src');
    expect(list.totals).toEqual({ symbols: 2, obligations: 2, noneTagged: 1, tagged: 1 });
    expect(list.unowned).toEqual(['src/free.ts']);
    expect(list.symbols[0]).toMatchObject({ symbol: '#cart', noneTagged: [], testsBeside: ['tests/cart.test.ts'] });
    expect(process.exitCode).toBeUndefined();
    for (const target of ['#ghost', '../..', '/etc']) {
      printed = [];
      process.exitCode = undefined;
      await mapCommand({ root, untagged: true, for: target });
      expect(process.exitCode).toBe(1);
      expect(text()).toMatch(/is not a declared symbol here|is outside this project/);
    }
    // no git here: the branch's changes cannot be listed, and it says so
    printed = [];
    await mapCommand({ root, untagged: true });
    expect(text()).toMatch(/The branch's changed files could not be listed: git has no ref `main` here/);
    expect(snapshot()).toBe(before);
  });
});
