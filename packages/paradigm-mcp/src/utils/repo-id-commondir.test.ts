// @keeps a folder shares another checkout's machine home and stores only when git's own files, read here, say it is a worktree of that repository; a crafted .git/commondir shares nothing
/**
 * The third 9.0 security review, M2. Real git, temp folders only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mainCheckoutPathOf, resetRepoIdCache } from './repo-id.js';
import { machineHomeFor } from './learning-stores.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  resetRepoIdCache();
});
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
function repo(prefix: string): string {
  const root = temp(prefix);
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  return root;
}

describe('M2: the main-checkout key', () => {
  it('a real linked worktree is keyed by its main checkout; the main checkout by itself', () => {
    const main = repo('m2-main-');
    const wt = path.join(temp('m2-wt-'), 'agent-1');
    expect(git(main, 'worktree', 'add', '-q', '-b', 'agent-1', wt).status).toBe(0);
    expect(mainCheckoutPathOf(main)).toBe(main);
    expect(mainCheckoutPathOf(wt)).toBe(main);
    expect(mainCheckoutPathOf(path.join(main, '.paradigm'))).toBe(path.join(main, '.paradigm'));
  });

  it('a crafted .git/commondir naming another project shares nothing: the folder is keyed by its own path', () => {
    const victim = repo('m2-victim-');
    // What an extracted archive can bring: a .git folder whose commondir points at another repository on this machine.
    const crafted = temp('m2-crafted-');
    fs.mkdirSync(path.join(crafted, '.paradigm'));
    fs.writeFileSync(path.join(crafted, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
    fs.mkdirSync(path.join(crafted, '.git'));
    fs.writeFileSync(path.join(crafted, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(crafted, '.git', 'commondir'), `${path.join(victim, '.git')}\n`);
    // git itself answers the victim's .git as the common dir
    const said = git(crafted, 'rev-parse', '--path-format=absolute', '--git-common-dir').stdout.trim();
    expect(fs.realpathSync(said)).toBe(path.join(victim, '.git'));
    expect(mainCheckoutPathOf(crafted)).not.toBe(victim);
    expect(machineHomeFor(crafted)).not.toBe(machineHomeFor(victim));
  });

  it('a .git FILE naming a worktree entry the repository does not have shares nothing', () => {
    const victim = repo('m2-victim-');
    const crafted = temp('m2-crafted-');
    fs.mkdirSync(path.join(crafted, '.paradigm'));
    fs.mkdirSync(path.join(victim, '.git', 'worktrees', 'real'), { recursive: true });
    fs.writeFileSync(path.join(victim, '.git', 'worktrees', 'real', 'gitdir'), `${path.join(victim, 'elsewhere', '.git')}\n`);
    fs.writeFileSync(path.join(victim, '.git', 'worktrees', 'real', 'commondir'), '../..\n');
    fs.writeFileSync(path.join(victim, '.git', 'worktrees', 'real', 'HEAD'), 'ref: refs/heads/main\n');
    // the crafted folder claims to be that worktree; the repository's own gitdir file names another path
    fs.writeFileSync(path.join(crafted, '.git'), `gitdir: ${path.join(victim, '.git', 'worktrees', 'real')}\n`);
    expect(mainCheckoutPathOf(crafted)).not.toBe(victim);
  });
});

describe('L2: supplied ids are compared folded to lower case', () => {
  it('an id that differs from a registered one only by case is that id: a second folder presenting it is unconfirmed', async () => {
    const { repoIdStanding } = await import('./repo-id.js');
    const a = temp('l2-a-');
    const b = temp('l2-b-');
    for (const [dir, id] of [[a, 'shared-team-id'], [b, 'Shared-Team-ID']] as const) {
      fs.mkdirSync(path.join(dir, '.gnomon'));
      fs.writeFileSync(path.join(dir, '.gnomon', 'project.yaml'), `repoId: ${id}\n`);
    }
    expect(repoIdStanding(a).state).toBe('registered');
    resetRepoIdCache();
    const second = repoIdStanding(b);
    expect(second.state).toBe('unconfirmed');
    expect(second.otherPaths).toEqual([a]);
  });
});
