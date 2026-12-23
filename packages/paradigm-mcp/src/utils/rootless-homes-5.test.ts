// @keeps Paradigm's files outside a Paradigm home are written under a root named for them: Conductor's session files, and one install key that every process reads back
/**
 * Fifth security check, B. Two regressions of "no root is guessed": a rootless
 * write outside every Paradigm home is refused, so `~/.conductor/sessions`
 * could not be made, and the install key at `~/.paradigm-install-key` was
 * never stored (the refusal was swallowed and each process made its own key).
 * HOME and PARADIGM_LEARNING_HOME are temp folders made here; the children run
 * with that environment passed explicitly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

const HERE = __dirname;
const TSX = path.resolve(HERE, '..', '..', '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const CHILD_TIMEOUT = 60_000;

let tmp: string;
let home: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rootless-5-')));
  home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PARADIGM_LEARNING_HOME = path.join(home, 'learning');
  vi.resetModules();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('Conductor session files (~/.conductor/sessions)', () => {
  it('register writes the file, list reads it, unregister removes it and says so', async () => {
    const c = await import('./conductor-loader.js');
    const entry = c.registerConductorSession({ pid: 4242, projectDir: path.join(tmp, 'p'), label: 'one' });
    const file = path.join(home, '.conductor', 'sessions', '4242.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).label).toBe('one');
    expect(entry.pid).toBe(4242);
    // listConductorSessions drops a pid that is not alive; this process is.
    c.registerConductorSession({ pid: process.pid, projectDir: path.join(tmp, 'p') });
    expect(c.listConductorSessions().map((s) => s.pid)).toContain(process.pid);
    expect(c.unregisterConductorSession(process.pid)).toBe(true);
    expect(fs.existsSync(path.join(home, '.conductor', 'sessions', `${process.pid}.json`))).toBe(false);
    expect(c.unregisterConductorSession(process.pid)).toBe(false);
  });

  it('a ~/.conductor that is itself a link works (taken by real path); a linked session file is neither written through nor reported removed', async () => {
    const elsewhere = path.join(tmp, 'conductor-real');
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(home, '.conductor'));
    const c = await import('./conductor-loader.js');
    c.registerConductorSession({ pid: 7, projectDir: tmp });
    expect(fs.existsSync(path.join(elsewhere, 'sessions', '7.json'))).toBe(true);
    const victim = path.join(tmp, 'victim.json');
    fs.writeFileSync(victim, 'mine');
    fs.symlinkSync(victim, path.join(elsewhere, 'sessions', '8.json'));
    expect(() => c.registerConductorSession({ pid: 8, projectDir: tmp })).toThrow();
    expect(fs.readFileSync(victim, 'utf8')).toBe('mine');
    expect(c.unregisterConductorSession(8)).toBe(false);
    expect(fs.readFileSync(victim, 'utf8')).toBe('mine');
  });
});

describe('the install key (hashHint)', () => {
  const hint = (): string => {
    const r = spawnSync(process.execPath, [TSX, '-e', `import { computeHashHint } from ${JSON.stringify(path.join(HERE, 'write-and-confirm.ts'))}; process.stdout.write(computeHashHint('the same content'));`], {
      cwd: tmp,
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT,
      env: { PATH: process.env.PATH ?? '', HOME: home, USERPROFILE: home, PARADIGM_LEARNING_HOME: path.join(home, 'learning') },
    });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };

  it('two separate processes compute the same hashHint, from a key stored at ~/.paradigm/install-key', () => {
    const a = hint();
    const b = hint();
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(b).toBe(a);
    const key = fs.readFileSync(path.join(home, '.paradigm', 'install-key'), 'utf8').trim();
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(home, '.paradigm', 'install-key')).mode & 0o077).toBe(0);
    expect(fs.existsSync(path.join(home, '.paradigm-install-key'))).toBe(false);
  }, CHILD_TIMEOUT * 2);

  it('an old ~/.paradigm-install-key is read once, kept as it is, and never written again', () => {
    const old = path.join(home, '.paradigm-install-key');
    const hex = 'ab'.repeat(32);
    fs.writeFileSync(old, `${hex}\n`);
    const before = fs.statSync(old).mtimeMs;
    const a = hint();
    expect(fs.readFileSync(path.join(home, '.paradigm', 'install-key'), 'utf8').trim()).toBe(hex);
    expect(fs.readFileSync(old, 'utf8')).toBe(`${hex}\n`);
    expect(fs.statSync(old).mtimeMs).toBe(before);
    // the new file is now the key: changing the old one changes nothing
    fs.writeFileSync(old, `${'cd'.repeat(32)}\n`);
    expect(hint()).toBe(a);
  }, CHILD_TIMEOUT * 2);
});

describe('session trails in the staged Gnomon mode (HOME/staged-project)', () => {
  afterEach(() => { delete process.env.PARADIGM_GNOMON_STAGED; });

  it('the session work log is written under the staged folder, not refused for being outside the repository', async () => {
    process.env.PARADIGM_GNOMON_STAGED = '1';
    const repo = path.join(tmp, 'repo');
    fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
    const w = await import('./session-work-log.js');
    w.appendSessionWorkEntry(repo, { ts: new Date().toISOString(), type: 'tool', summary: 'x' } as never);
    const staged = path.join(home, 'staged-project');
    const files = fs.existsSync(staged) ? fs.readdirSync(staged, { recursive: true }).map(String) : [];
    expect(files.some((f) => f.endsWith('.jsonl') || f.endsWith('.json'))).toBe(true);
    expect(fs.readdirSync(path.join(repo, '.paradigm'))).toEqual([]);
    w.clearSessionWorkLog(repo);
    const log = files.find((f) => f.endsWith('.jsonl') || f.endsWith('.json')) as string;
    expect(fs.readFileSync(path.join(staged, log), 'utf8')).toBe('');
  });

  it('breadcrumbs are written under the staged folder', async () => {
    process.env.PARADIGM_GNOMON_STAGED = '1';
    const repo = path.join(tmp, 'repo2');
    fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
    const t = await import('./session-tracker.js');
    const tracker = t.getSessionTracker();
    tracker.setRootDir(repo);
    tracker.addBreadcrumb('did a thing', 'summary');
    const staged = path.join(home, 'staged-project');
    const files = fs.existsSync(staged) ? fs.readdirSync(staged, { recursive: true }).map(String) : [];
    expect(files.some((f) => f.endsWith('session-breadcrumbs.json'))).toBe(true);
    expect(fs.readdirSync(path.join(repo, '.paradigm'))).toEqual([]);
  });
});

