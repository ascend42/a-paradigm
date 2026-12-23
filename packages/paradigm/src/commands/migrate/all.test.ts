/**
 * paradigm migrate --all (#migrate-all): discovery from records, and the rules
 * for writing into other repositories. HOME is a temp directory and discovery
 * is pointed at fixtures; nothing here reads the developer's real home or
 * projects. `git` on PATH is a logging wrapper, so "never pushes" is asserted
 * on what was actually run.
 */
import { vi, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { MigrationStep } from './types.js';
import { CLI_VERSION, loadMigrationState } from './detector.js';
import { discoverProjects, homeInventory, migrateAll } from './all.js';
// timed out at 5 s when the whole suite runs at once (passes alone): the multi-process hook tests' limit
import { SHELL_TEST_TIMEOUT } from '../../test-shell-utils.js';

// Every test here starts several processes (shells, git, node). Under the whole suite's load single tests,
// a different one each run, passed the 5 s default while passing alone: the file takes the limit the other
// multi-process hook tests have.
vi.setConfig({ testTimeout: SHELL_TEST_TIMEOUT });

const WIN = process.platform === 'win32';
let base: string;
let home: string;
let repos: string;
let gitLog: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PATH: process.env.PATH };
const realGit = execFileSync(WIN ? 'where' : 'which', ['git'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();

const w = (dir: string, rel: string, text: string): void => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const git = (cwd: string, ...args: string[]): string =>
  execFileSync(realGit, ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      const rel = path.relative(dir, p);
      if (rel.endsWith(path.join('.git', 'index')) || rel === 'git.log') continue;
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { out[`${rel}/`] = 'dir'; walk(p); }
      else if (st.isFile()) out[rel] = createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

/** A committed Paradigm project in a git repository, recorded in the home the way the MCP server records it. */
function project(name: string, opts: { record?: boolean; remote?: boolean } = {}): string {
  const dir = path.join(repos, name);
  w(dir, '.paradigm/config.yaml', `version: "2.0"\nproject: ${name}\n`);
  w(dir, 'src.ts', 'export const a = 1;\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  if (opts.remote) {
    const bare = path.join(base, 'remotes', `${name}.git`);
    fs.mkdirSync(path.dirname(bare), { recursive: true });
    git(base, 'init', '-q', '--bare', bare);
    git(dir, 'remote', 'add', 'origin', bare);
    git(dir, 'push', '-q', '-u', 'origin', 'main');
  }
  if (opts.record !== false) record(dir);
  return dir;
}

let recordSeq = 0;
function record(dir: string): void {
  w(home, `.paradigm/sessions/${String(++recordSeq).padStart(12, '0')}/_project-meta.json`, JSON.stringify({ name: path.basename(dir), path: dir, lastSeen: 'x' }));
}

/** Writes `migrated.txt` once per project; a project named `bad*` fails. */
function fakeRegistry(extra: MigrationStep[] = []): MigrationStep[] {
  return [
    {
      id: 'fake-touch', introducedIn: '9.0.0', description: 'touch', category: 'format', auto: true,
      check: async (r) => ({ needed: !fs.existsSync(path.join(r, 'migrated.txt')), reason: 'no migrated.txt' }),
      apply: async (r, o) => {
        if (path.basename(r).startsWith('bad')) throw new Error('this project cannot be migrated');
        if (o.dryRun) return { status: 'skipped', message: 'would write migrated.txt', filesCreated: ['migrated.txt'] };
        fs.writeFileSync(path.join(r, 'migrated.txt'), 'done\n');
        return { status: 'applied', message: 'wrote migrated.txt', filesCreated: ['migrated.txt'] };
      },
    },
    ...extra,
  ];
}

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-all-')));
  home = path.join(base, 'home');
  repos = path.join(base, 'repos');
  gitLog = path.join(base, 'git.log');
  fs.mkdirSync(path.join(home, '.paradigm'), { recursive: true });
  fs.mkdirSync(repos, { recursive: true });
  fs.writeFileSync(gitLog, '');
  // A `git` that records every invocation, then runs the real one.
  const bin = path.join(base, 'bin');
  fs.mkdirSync(bin);
  if (WIN) fs.writeFileSync(path.join(bin, 'git.cmd'), `@echo off\r\necho %* >> "${gitLog}"\r\n"${realGit}" %*\r\n`);
  else fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${gitLog}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ''}`;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  recordSeq = 0;
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

const run = (over: Parameters<typeof migrateAll>[0] = {}) =>
  migrateAll({ homeDir: home, tempDirs: [path.join(base, 'tmp')], registry: fakeRegistry(), ...over });

describe('discovery', () => {
  it('reads the recorded projects, de-duplicated by real path, and skips missing, temp, node_modules, the home and worktrees', { timeout: SHELL_TEST_TIMEOUT }, () => {
    const alpha = project('alpha');
    const beta = project('beta');
    record(alpha); // recorded twice
    const link = path.join(base, 'alpha-link');
    fs.symlinkSync(alpha, link, 'dir');
    record(link); // and once more through a symlink
    record(path.join(repos, 'deleted-long-ago')); // the path no longer exists
    fs.mkdirSync(path.join(repos, 'not-paradigm'));
    record(path.join(repos, 'not-paradigm')); // exists, but holds no .paradigm/config.yaml
    const scratch = path.join(base, 'tmp', 'scratch');
    w(scratch, '.paradigm/config.yaml', 'version: "2.0"\n');
    record(scratch); // a temp directory
    const vendored = path.join(alpha, 'node_modules', 'dep');
    w(vendored, '.paradigm/config.yaml', 'version: "2.0"\n');
    record(vendored);
    w(home, '.paradigm/config.yaml', 'version: "2.0"\n');
    record(home); // the home itself is never a project
    const tree = path.join(alpha, '.claude', 'worktrees', 'agent-1');
    git(alpha, 'worktree', 'add', '-q', tree, '-b', 'agent-1');
    record(tree); // a worktree checkout of a listed project

    const found = discoverProjects({ home, tempDirs: [path.join(base, 'tmp')] });
    expect(found.projects.map((p) => [p.name, p.path, p.source])).toEqual([['alpha', alpha, 'record'], ['beta', beta, 'record']]);
    expect(found.skipped.map((s) => s.reason).sort()).toEqual(['inside node_modules', 'temp directory', 'worktree of alpha']);
  });

  it('--root adds a folder, scanned two levels deep', () => {
    project('known');
    const extra = path.join(base, 'extra');
    w(extra, 'one/.paradigm/config.yaml', 'version: "2.0"\n');
    w(extra, 'group/two/.paradigm/config.yaml', 'version: "2.0"\n');
    w(extra, 'group/deep/three/.paradigm/config.yaml', 'version: "2.0"\n'); // three levels: not found
    w(extra, 'one/node_modules/x/.paradigm/config.yaml', 'version: "2.0"\n');
    const found = discoverProjects({ home, roots: [extra], tempDirs: [] });
    expect(found.projects.map((p) => `${p.name}:${p.source}`)).toEqual(['known:record', 'one:root', 'two:root']);
    // with no record and no --root there is no disk walk
    expect(discoverProjects({ home: path.join(base, 'empty-home'), tempDirs: [] }).projects).toEqual([]);
  });

  it('counts what home steps would consider, without opening anything for writing', () => {
    w(home, '.paradigm/agents/a.agent', 'id: a\n');
    w(home, '.paradigm/agents/b.agent', 'id: b\n');
    w(home, '.paradigm/notebooks/a/nb-1.yaml', 'id: nb-1\n');
    w(home, '.paradigm/habits.yaml', 'habits:\n  - id: h1\n  - id: h2\n  - id: h3\n');
    expect(homeInventory(home)).toEqual({ agents: 2, notebookEntries: 1, habits: 3 });
  });
});

describe('--all is a dry run; --all --apply follows the rules for other repositories', () => {
  it('--all alone lists every project and writes nothing, in any project or in the home', async () => {
    project('alpha');
    project('beta');
    const before = treeHash(base);
    const result = await run();
    expect(treeHash(base)).toEqual(before);
    expect(result.dryRun).toBe(true);
    expect(result.rows.map((r) => [r.project, r.configVersion, r.migratedWith, r.pending, r.result])).toEqual([
      ['alpha', '2.0', null, 1, 'would apply 1'],
      ['beta', '2.0', null, 1, 'would apply 1'],
    ]);
    expect(result.errors).toBe(0);
  });

  it('works on a new branch from HEAD, does not commit, and never pushes', async () => {
    const alpha = project('alpha', { remote: true });
    const remoteBefore = treeHash(path.join(base, 'remotes'));
    const headBefore = git(alpha, 'rev-parse', 'HEAD');
    fs.writeFileSync(gitLog, '');
    const result = await run({ apply: true });
    expect(result.rows[0]).toMatchObject({ project: 'alpha', outcome: 'migrated' });
    expect(result.rows[0].result).toContain(`migrated on paradigm/migrate-${CLI_VERSION}`);
    expect(result.rows[0].result).toContain('not committed');
    expect(git(alpha, 'symbolic-ref', '--short', 'HEAD')).toBe(`paradigm/migrate-${CLI_VERSION}`);
    expect(git(alpha, 'rev-parse', 'HEAD')).toBe(headBefore); // no commit
    expect(git(alpha, 'rev-parse', 'main')).toBe(headBefore);
    expect(fs.readFileSync(path.join(alpha, 'migrated.txt'), 'utf8')).toBe('done\n');
    // nothing reached the remote, and `git push` was never run
    expect(treeHash(path.join(base, 'remotes'))).toEqual(remoteBefore);
    const invoked = fs.readFileSync(gitLog, 'utf8').split('\n').filter(Boolean);
    expect(invoked.length).toBeGreaterThan(0);
    expect(invoked.filter((l) => /\bpush\b/.test(l))).toEqual([]);
  });

  it('--commit makes one commit in the repository convention, and still does not push', async () => {
    const alpha = project('alpha', { remote: true });
    w(alpha, 'untracked-notes.txt', 'mine\n'); // the user's own untracked file is not swept into the commit
    const remoteBefore = treeHash(path.join(base, 'remotes'));
    const headBefore = git(alpha, 'rev-parse', 'HEAD');
    fs.writeFileSync(gitLog, '');
    const result = await run({ apply: true, commit: true });
    expect(result.rows[0].result).toMatch(/committed [0-9a-f]{7}/);
    expect(git(alpha, 'rev-list', '--count', `${headBefore}..HEAD`)).toBe('1');
    const message = git(alpha, 'log', '-1', '--format=%B');
    expect(message.split('\n')[0]).toBe(`chore(#paradigm-migrate): migrate to ${CLI_VERSION}`);
    expect(message).toMatch(/^Symbols: #paradigm-migrate$/m);
    const committed = git(alpha, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort();
    expect(committed).toEqual(['.paradigm/migrate.yaml', 'migrated.txt']);
    expect(git(alpha, 'status', '--porcelain').split('\n')).toContain('?? untracked-notes.txt');
    expect(treeHash(path.join(base, 'remotes'))).toEqual(remoteBefore);
    expect(fs.readFileSync(gitLog, 'utf8').split('\n').filter((l) => /\bpush\b/.test(l))).toEqual([]);
  });

  it('skips a project with uncommitted changes to tracked files, unless --allow-dirty', async () => {
    const dirty = project('dirty');
    const clean = project('clean');
    fs.writeFileSync(path.join(dirty, 'src.ts'), 'export const a = 2;\n');
    const before = treeHash(dirty);
    const result = await run({ apply: true });
    const byName = Object.fromEntries(result.rows.map((r) => [r.project, r]));
    expect(byName.dirty.outcome).toBe('skipped');
    expect(byName.dirty.result).toContain('uncommitted changes to tracked files');
    expect(treeHash(dirty)).toEqual(before);
    expect(git(dirty, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(byName.clean.outcome).toBe('migrated');
    expect(fs.existsSync(path.join(clean, 'migrated.txt'))).toBe(true);
    expect(result.errors).toBe(0); // a skip is not an error

    // dirt under .paradigm/ that is a record a person commits (lore, here) is still dirt, and the row says so
    const logs = project('records-only');
    w(logs, '.paradigm/lore/entries/2026-12-01/L-1.yaml', 'id: L-1\n');
    git(logs, 'add', '-A');
    git(logs, 'commit', '-qm', 'lore');
    w(logs, '.paradigm/lore/entries/2026-12-01/L-1.yaml', 'id: L-1\ntitle: edited\n');
    expect((await run()).rows.find((r) => r.project === 'records-only')?.result).toBe('would apply 1; dirty (only .paradigm/ files): --apply would skip it');
    expect((await run()).rows.find((r) => r.project === 'dirty')?.result).toBe('would apply 1; dirty: --apply would skip it');
    const skippedLogs = (await run({ apply: true })).rows.find((r) => r.project === 'records-only');
    expect(skippedLogs?.result).toContain('all under .paradigm/');
    expect(fs.existsSync(path.join(logs, 'migrated.txt'))).toBe(false);

    const allowed = await run({ apply: true, allowDirty: true });
    expect(allowed.rows.find((r) => r.project === 'dirty')?.outcome).toBe('migrated');
    expect(fs.readFileSync(path.join(dirty, 'src.ts'), 'utf8')).toBe('export const a = 2;\n');
  });

  it('a project whose only uncommitted tracked changes are session-written files is migrated; those files are untouched and never committed', async () => {
    const p = project('session-logs');
    const SESSION = ['.paradigm/events/stream.jsonl', '.paradigm/work-log/2026-12-01/WL-1.yaml', '.paradigm/session-breadcrumbs.json', '.paradigm/session-checkpoint.json', 'pkg/.paradigm/events/promotion-decisions.jsonl'];
    for (const f of SESSION) w(p, f, 'one\n');
    git(p, 'add', '-A', '-f');
    git(p, 'commit', '-qm', 'tracked session files');
    for (const f of SESSION) w(p, f, 'one\ntwo\n');
    git(p, 'add', '.paradigm/events/stream.jsonl'); // one of them is even staged

    expect((await run()).rows.find((r) => r.project === 'session-logs')?.result).toBe('would apply 1; clean (session logs changed)');

    const row = (await run({ apply: true, commit: true })).rows.find((r) => r.project === 'session-logs')!;
    expect(row.outcome).toBe('migrated');
    expect(row.result).toContain('clean (session logs changed)');
    expect(fs.existsSync(path.join(p, 'migrated.txt'))).toBe(true);
    // untouched on disk
    for (const f of SESSION) expect(fs.readFileSync(path.join(p, f), 'utf8'), f).toBe('one\ntwo\n');
    // not in the migration commit, and still uncommitted afterwards
    const committed = git(p, 'show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean);
    expect(committed).toContain('migrated.txt');
    for (const f of SESSION) expect(committed, f).not.toContain(f);
    const stillDirty = git(p, 'status', '--porcelain', '--untracked-files=no').split('\n').map((l) => l.slice(3)).sort();
    expect(stillDirty).toEqual([...SESSION].sort());

    // one real change beside the logs and it is dirty again
    const mixed = project('logs-and-source');
    w(mixed, '.paradigm/events/stream.jsonl', 'one\n');
    git(mixed, 'add', '-A', '-f');
    git(mixed, 'commit', '-qm', 'log');
    w(mixed, '.paradigm/events/stream.jsonl', 'one\ntwo\n');
    fs.writeFileSync(path.join(mixed, 'src.ts'), 'export const a = 3;\n');
    expect((await run({ apply: true })).rows.find((r) => r.project === 'logs-and-source')?.outcome).toBe('skipped');
  });

  it('isSessionWritten: logs, markers and rebuilt indexes; never lore, tasks, config or source', async () => {
    const { isSessionWritten } = await import('./git.js');
    for (const f of ['.paradigm/events/stream.jsonl', '.paradigm/work-log/2026-12-21/x.yaml', '.paradigm/session-breadcrumbs.json', '.paradigm/session-breadcrumbs.prev.json',
      '.paradigm/session-checkpoint.json', '.paradigm/.sessions/abc.touched', '.paradigm/.habits-blocking', '.paradigm/scan-index.json', '.paradigm/navigator.yaml',
      '.paradigm/sentinel/sentinel.db', '.paradigm/lore/timeline.yaml', 'packages/a/.paradigm/events/x.jsonl', '.paradigm/import-edges.json.12.tmp']) {
      expect(isSessionWritten(f), f).toBe(true);
    }
    for (const f of ['.paradigm/lore/entries/2026-12-01/L-1.yaml', '.paradigm/tasks/index.yaml', '.paradigm/config.yaml', '.paradigm/habits.yaml', '.paradigm/notebooks/a/nb-1.yaml',
      '.paradigm/decisions/TD-1.yaml', 'src/events/stream.jsonl', 'events/stream.jsonl', '.paradigm', '.paradigm/', '.paradigm/session-breadcrumbs.json.bak']) {
      expect(isSessionWritten(f), f).toBe(false);
    }
  });

  it('restores the original branch when the migration changed nothing, and --no-branch stays put', async () => {
    const alpha = project('alpha');
    git(alpha, 'checkout', '-q', '-b', 'feature');
    // pending (so a branch is made) but the step writes nothing
    const noop: MigrationStep[] = [{
      id: 'fake-noop', introducedIn: 'evergreen', description: 'noop', category: 'format', auto: true,
      check: async () => ({ needed: true, reason: 'always' }),
      apply: async () => ({ status: 'skipped', message: 'nothing to write' }),
    }];
    // a committed state file at this version, so the run has nothing to record either
    w(alpha, '.paradigm/migrate.yaml', `version: "1.0"\ncliVersion: ${CLI_VERSION}\nlastMigrated: "2026-01-01T00:00:00.000Z"\napplied: []\n`);
    git(alpha, 'add', '-A');
    git(alpha, 'commit', '-qm', 'state');
    const result = await run({ apply: true, registry: noop });
    expect(result.rows[0].result).toBe('up to date (nothing changed)');
    expect(git(alpha, 'symbolic-ref', '--short', 'HEAD')).toBe('feature');
    expect(git(alpha, 'branch', '--list', 'paradigm/*')).toBe('');

    const beta = project('beta');
    const stay = await run({ apply: true, branch: false });
    expect(stay.rows.find((r) => r.project === 'beta')?.result).toContain('migrated on main');
    expect(git(beta, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git(beta, 'branch', '--list', 'paradigm/*')).toBe('');
  });

  it('never reuses a migrate branch left by an earlier run', async () => {
    const alpha = project('alpha');
    git(alpha, 'branch', `paradigm/migrate-${CLI_VERSION}`);
    const result = await run({ apply: true });
    expect(result.rows[0].outcome).toBe('skipped');
    expect(result.rows[0].result).toContain('already exists');
    expect(fs.existsSync(path.join(alpha, 'migrated.txt'))).toBe(false);
  });

  it('one failing project is reported, the run continues, and only then is the status non-zero', async () => {
    project('alpha');
    const bad = project('bad-one');
    project('zeta');
    const result = await run({ apply: true });
    expect(result.rows.map((r) => [r.project, r.outcome])).toEqual([['alpha', 'migrated'], ['bad-one', 'error'], ['zeta', 'migrated']]);
    expect(result.rows[1].result).toContain('fake-touch failed');
    expect(result.errors).toBe(1);
    // the failed step wrote nothing; the project's own files are as they were
    expect(fs.existsSync(path.join(bad, 'migrated.txt'))).toBe(false);
    expect(git(bad, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect((await run({ apply: true, registry: fakeRegistry().map((s) => ({ ...s, apply: async () => ({ status: 'skipped' as const, message: 'x' }) })) })).errors).toBe(0);
  });

  // @covers #migrate-all:round-trip seen file
  it('never writes the home: its steps are checked and reported with the command that applies them', async () => {
    const order: string[] = [];
    const homeStep: MigrationStep = {
      id: 'fake-home', introducedIn: '9.0.0', scope: 'home', description: 'home', category: 'agent', auto: true,
      check: async (h) => ({ needed: !fs.existsSync(path.join(h, '.paradigm', 'home-done')), reason: 'not done' }),
      apply: async (h, o) => {
        if (o.dryRun) return { status: 'skipped', message: 'would mark the home' };
        order.push('home');
        fs.writeFileSync(path.join(h, '.paradigm', 'home-done'), '');
        return { status: 'applied', message: 'marked the home' };
      },
    };
    const registry = fakeRegistry([homeStep]).map((s) => (s.id === 'fake-touch'
      ? { ...s, apply: async (r: string, o: { dryRun?: boolean }) => { if (!o.dryRun) order.push(path.basename(r)); return s.apply(r, o); } }
      : s));
    project('alpha');
    project('beta');
    const homeBefore = treeHash(path.join(home, '.paradigm'));
    const dry = await run({ registry });
    expect(dry.home).toMatchObject({ steps: 1, pending: 1 });
    expect(dry.home.result).toContain('not applied from --all: 1 pending. Run: paradigm migrate --home');
    expect(order).toEqual([]);

    const applied = await run({ apply: true, registry });
    // the projects were migrated; the home step never ran and the home holds nothing new
    expect(order).toEqual(['alpha', 'beta']);
    expect(applied.home.result).toContain('not applied from --all');
    expect(applied.home.pending).toBe(1);
    expect(fs.existsSync(path.join(home, '.paradigm', 'home-done'))).toBe(false);
    expect(loadMigrationState(home)).toBeNull();
    expect(treeHash(path.join(home, '.paradigm'))).toEqual(homeBefore);
  });

  // @covers #migrate-all:round-trip seen file
  it('a project whose config cannot be read, or whose .paradigm is a link, is skipped and reported; the rest are migrated', async () => {
    project('alpha');
    const broken = project('broken');
    fs.writeFileSync(path.join(broken, '.paradigm', 'config.yaml'), 'version: [unclosed\n  project: {');
    git(broken, 'commit', '-qam', 'break the config');
    const listy = project('listy');
    fs.writeFileSync(path.join(listy, '.paradigm', 'config.yaml'), '- just\n- a list\n');
    git(listy, 'commit', '-qam', 'not a mapping');
    project('zeta');
    const brokenBefore = treeHash(broken);
    const dry = await run();
    expect(dry.rows.map((r) => [r.project, r.outcome])).toEqual([['alpha', 'would-apply'], ['broken', 'skipped'], ['listy', 'skipped'], ['zeta', 'would-apply']]);
    expect(dry.rows[1].result).toMatch(/^skipped: \.paradigm\/config\.yaml could not be read/);
    expect(dry.rows[2].result).toBe('skipped: .paradigm/config.yaml is not a YAML mapping');
    const applied = await run({ apply: true });
    expect(applied.rows.map((r) => [r.project, r.outcome])).toEqual([['alpha', 'migrated'], ['broken', 'skipped'], ['listy', 'skipped'], ['zeta', 'migrated']]);
    expect(applied.errors).toBe(0);
    expect(treeHash(broken)).toEqual(brokenBefore);
    expect(git(broken, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
  });
});
