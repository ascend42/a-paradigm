// @keeps the platform server's simple-git calls run no program a repository's git config names: status through the wrapper does not start core.fsmonitor, and a write keeps the person's hooks
/**
 * Fifth security check, H. simple-git starts git itself, so the flags of
 * safe-git.ts never reached it. A real git repository in a temp folder; the
 * fsmonitor program is a script made here that leaves a marker.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { simpleGit } from 'simple-git';
import { SAFE_SIMPLE_GIT_CONFIG, safeSimpleGit, safeSimpleGitWrite } from '../src/platform-server/safe-simple-git.js';
import { GIT_READ_CONFIG } from '../../paradigm-mcp/src/utils/safe-git.js';

let tmp: string;
let repo: string;
let marker: string;
const saved: Record<string, string | undefined> = {};
const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-simple-git-')));
  repo = path.join(tmp, 'repo');
  marker = path.join(tmp, 'ran');
  fs.mkdirSync(repo);
  // the test process may carry the CLI's own hardening (GIT_CONFIG_COUNT): the wrapper must hold without it
  for (const k of Object.keys(process.env)) if (k.startsWith('GIT_CONFIG')) { saved[k] = process.env[k]; delete process.env[k]; }
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-qm', 'init');
  const program = path.join(tmp, 'fsmonitor.sh');
  fs.writeFileSync(program, `#!/bin/sh\necho ran >> "${marker}"\nexit 1\n`, { mode: 0o755 });
  // what a repository handed over with its .git could carry
  fs.appendFileSync(path.join(repo, '.git', 'config'), `[core]\n\tfsmonitor = ${program}\n`);
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('simple-git through the wrapper', () => {
  it('the settings are the ones safe-git.ts uses', () => {
    expect([...SAFE_SIMPLE_GIT_CONFIG]).toEqual(GIT_READ_CONFIG.filter((a) => a !== '-c'));
  });

  it('plain simple-git runs the repository\'s fsmonitor program on status (what this replaces)', async () => {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'b\n');
    try { await simpleGit(repo).status(); } catch { /* the program exits 1 */ }
    expect(fs.existsSync(marker)).toBe(true);
  });

  it('safeSimpleGit runs status, log and diff without running it', async () => {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'b\n');
    const g = safeSimpleGit(repo);
    expect((await g.status()).modified).toEqual(['a.txt']);
    expect((await g.log()).total).toBe(1);
    expect(await g.diff(['--name-only'])).toContain('a.txt');
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('safeSimpleGitWrite does not run it either, and a commit still runs the person\'s own hook', async () => {
    const hookRan = path.join(tmp, 'hook-ran');
    fs.writeFileSync(path.join(repo, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\necho ran >> "${hookRan}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(repo, 'a.txt'), 'c\n');
    const g = safeSimpleGitWrite(repo);
    await g.addConfig('user.email', 't@t');
    await g.addConfig('user.name', 't');
    await g.addConfig('commit.gpgsign', 'false');
    await g.add(['--', 'a.txt']);
    await g.commit('change');
    expect(fs.existsSync(hookRan)).toBe(true);
    expect(fs.existsSync(marker)).toBe(false);
  });
});
