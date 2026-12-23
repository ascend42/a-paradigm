// @keeps `paradigm hooks install` and `uninstall` write and remove git hooks only in the project or its own git folder: a core.hooksPath that names any other folder is left and named
/**
 * Fifth security check, G. The git hooks folder came from `git rev-parse
 * --git-path hooks`, which honours `core.hooksPath` from the repository's own
 * config: a repository handed over with its .git (an archive, a shared
 * folder) could point it at any folder, and the install wrote three scripts
 * there. HOME, the repository and the victim folder are temp folders made here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createTempProject } from '../../test-utils.js';
import { gitHooksDir, gitHooksDirOutside } from './git-hook-state.js';

let cleanup: (() => void) | undefined;
let rootDir: string;
let tmp: string;
let victim: string;
let printed: string[];
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };
const env = (): NodeJS.ProcessEnv => ({ ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });
const g = (cwd: string, ...a: string[]): string => execFileSync('git', a, { cwd, env: env(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

beforeEach(() => {
  const project = createTempProject({ withGit: true });
  rootDir = fs.realpathSync(project.rootDir);
  cleanup = project.cleanup;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-path-5-')));
  victim = path.join(tmp, 'victim');
  fs.mkdirSync(victim);
  fs.mkdirSync(path.join(tmp, 'home'));
  fs.writeFileSync(path.join(tmp, 'gitconfig'), '');
  process.env.HOME = path.join(tmp, 'home');
  process.env.USERPROFILE = path.join(tmp, 'home');
  process.env.PARADIGM_LEARNING_HOME = path.join(tmp, 'home', 'learning');
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { printed.push(a.join(' ')); });
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('a git hooks folder outside the project', () => {
  it('a repository whose own config sets core.hooksPath to another folder: nothing is written there, and it is named', async () => {
    g(rootDir, 'init', '-q');
    g(rootDir, 'config', 'core.hooksPath', victim);
    expect(gitHooksDir(rootDir)).toBe(victim);
    const { hooksInstallCommand } = await import('./index.js');
    const plan = { changed: [] as string[], refused: [] as string[] };
    await hooksInstallCommand({ git: true, force: true, plan } as never);
    expect(fs.readdirSync(victim)).toEqual([]);
    expect(printed.join('\n')).toContain(victim);
    expect(printed.join('\n')).toMatch(/left/);
    expect(plan.refused.join('\n')).toMatch(/git hooks: left \(/);
    // nothing in the repository's own hooks folder either: git would not run it
    expect(fs.existsSync(path.join(rootDir, '.git', 'hooks', 'post-commit'))).toBe(false);
  });

  it('uninstall removes nothing from it, even a file that looks like a Paradigm hook', async () => {
    g(rootDir, 'init', '-q');
    const { hooksInstallCommand, hooksUninstallCommand } = await import('./index.js');
    await hooksInstallCommand({ postCommit: true });
    const ours = fs.readFileSync(path.join(rootDir, '.git', 'hooks', 'post-commit'), 'utf8');
    fs.writeFileSync(path.join(victim, 'post-commit'), ours);
    g(rootDir, 'config', 'core.hooksPath', victim);
    await hooksUninstallCommand({} as never);
    expect(fs.readFileSync(path.join(victim, 'post-commit'), 'utf8')).toBe(ours);
    expect(printed.join('\n')).toContain(victim);
  });

  it('a linked worktree, whose hooks folder is in the main checkout git folder, is still written', async () => {
    g(rootDir, 'init', '-q');
    g(rootDir, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'init');
    const wt = path.join(tmp, 'wt');
    g(rootDir, 'worktree', 'add', '-q', '-b', 'wtb', wt);
    expect(gitHooksDirOutside(wt, gitHooksDir(wt) as string)).toBeNull();
    vi.spyOn(process, 'cwd').mockReturnValue(wt);
    const { hooksInstallCommand } = await import('./index.js');
    await hooksInstallCommand({ postCommit: true });
    expect(fs.existsSync(path.join(rootDir, '.git', 'hooks', 'post-commit'))).toBe(true);
  });

  it('the judgment: inside the project or its real git common dir, by real path', () => {
    g(rootDir, 'init', '-q');
    expect(gitHooksDirOutside(rootDir, path.join(rootDir, '.git', 'hooks'))).toBeNull();
    expect(gitHooksDirOutside(rootDir, path.join(rootDir, '.githooks'))).toBeNull();
    expect(gitHooksDirOutside(rootDir, victim)).toMatch(/outside the project and its git folder/);
    // a link inside the git folder that points out is outside, by real path
    fs.rmSync(path.join(rootDir, '.git', 'hooks'), { recursive: true, force: true });
    fs.symlinkSync(victim, path.join(rootDir, '.git', 'hooks'));
    expect(gitHooksDirOutside(rootDir, path.join(rootDir, '.git', 'hooks'))).toMatch(/outside the project and its git folder/);
  });
});
