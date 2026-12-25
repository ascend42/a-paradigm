// @keeps the hooks judge a learning home inside a project exactly as the writer does: no state lookup and no learning row under it, and the shell test equals the TypeScript one case by case
/**
 * Fifth security check, I. `_pm_home_in_project` (paradigm-resolve.sh) and
 * `homeInsideProject` (paradigm-mcp utils/safe-write.ts) are one rule in two
 * languages. HOME and every folder are temp folders made here; the shell
 * runs with that environment passed explicitly.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { homeInsideProject } from '../../paradigm-mcp/src/utils/safe-write.js';

const RESOLVE = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts', 'paradigm-resolve.sh');
let tmp: string;
let home: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

function shell(script: string, learning: string | undefined, sh = 'sh'): { status: number | null; stdout: string } {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home };
  if (learning !== undefined) env.PARADIGM_LEARNING_HOME = learning;
  const r = spawnSync(sh, ['-c', `. "$1"; ${script}`, 'sh', RESOLVE], { encoding: 'utf8', env, cwd: tmp });
  return { status: r.status, stdout: r.stdout };
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'home-in-project-sh-')));
  home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('_pm_home_in_project equals homeInsideProject', () => {
  it('case by case', () => {
    const repo = path.join(home, 'work', 'repo');
    fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'project: demo\n');
    const gitRepo = path.join(home, 'src', 'g');
    fs.mkdirSync(path.join(gitRepo, '.git'), { recursive: true });
    const worktree = path.join(home, 'src', 'wt');
    fs.mkdirSync(worktree, { recursive: true });
    fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: elsewhere\n');
    fs.mkdirSync(path.join(repo, 'inner'));
    fs.symlinkSync(path.join(repo, 'inner'), path.join(home, 'linked'));
    const outsideHome = path.join(tmp, 'vol', 'checkout');
    fs.mkdirSync(path.join(outsideHome, '.git'), { recursive: true });
    fs.mkdirSync(path.join(home, '.git')); // dotfiles in git: the home itself is never the project
    fs.mkdirSync(path.join(home, 'plain', 'learning'), { recursive: true });
    const cases: Array<[string, boolean]> = [
      [path.join(repo, '.learning'), true],
      [path.join(repo, 'not', 'there', 'yet'), true],
      [path.join(gitRepo, 'state'), true],
      [gitRepo, false], // the top of a repository with a .git and no config is a home (9.0.1)
      [worktree, false], // a worktree top: the same
      [repo, true], // a Paradigm project is never a home, at its own top either
      [path.join(worktree, 'state'), true],
      [path.join(home, 'linked'), true],
      [path.join(home, 'linked', 'deeper'), true],
      [path.join(outsideHome, 'state'), true],
      [path.join(home, 'plain', 'learning'), false],
      [path.join(home, 'new-learning'), false],
      [path.join(tmp, 'elsewhere', 'learning'), false],
      ['relative/learning', false],
    ];
    for (const [learning, inside] of cases) {
      process.env.PARADIGM_LEARNING_HOME = learning;
      expect(homeInsideProject(learning) !== null, `ts: ${learning}`).toBe(inside);
      for (const sh of ['sh', 'bash']) {
        expect(shell('_pm_home_in_project', learning, sh).status === 0, `${sh}: ${learning}`).toBe(inside);
      }
    }
    expect(shell('_pm_home_in_project', undefined).status).toBe(1);
  });
});

describe('the hooks use no state under a learning home inside a project', () => {
  it('_pm_state_key answers nothing, so no lookup file is read there', () => {
    const repo = path.join(home, 'work', 'repo');
    fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'project: demo\n');
    const learning = path.join(repo, '.learning');
    // a lookup file the repository ships, at the path the hook would derive
    const lookup = path.join(learning, `state-at${repo}`, '.paradigm-state');
    fs.mkdirSync(path.dirname(lookup), { recursive: true });
    fs.writeFileSync(lookup, `paradigm-state 2\nroot ${repo}\n${path.join(tmp, 'planted', 'sessions')}\nreal ${repo}\n`);
    const r = shell('if _pm_state_read "$2"; then printf "read %s" "$PM_ST"; else printf "none"; fi', learning);
    expect(spawnSync('sh', ['-c', `. "$1"; if _pm_state_read "$2"; then printf "read %s" "$PM_ST"; else printf none; fi`, 'sh', RESOLVE, repo], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: home, PARADIGM_LEARNING_HOME: learning } }).stdout).toBe('none');
    expect(r.stdout).toBe('none');
    // outside any project the same file is read
    const good = path.join(home, 'learning');
    const lookup2 = path.join(good, `state-at${repo}`, '.paradigm-state');
    fs.mkdirSync(path.dirname(lookup2), { recursive: true });
    fs.writeFileSync(lookup2, `paradigm-state 2\nroot ${repo}\n${path.join(good, 'machine', 'x', 'sessions')}\nreal ${repo}\n`);
    expect(spawnSync('sh', ['-c', `. "$1"; if _pm_state_read "$2"; then printf "read %s" "$PM_ST"; else printf none; fi`, 'sh', RESOLVE, repo], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: home, PARADIGM_LEARNING_HOME: good } }).stdout).toBe(`read ${path.join(good, 'machine', 'x', 'sessions')}`);
  });

  it('_pm_learn_ok refuses a row file under it', () => {
    const repo = path.join(home, 'work', 'repo');
    fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'project: demo\n');
    const other = path.join(home, 'work', 'other');
    const run = (learning: string): number | null => spawnSync('sh', ['-c', `. "$1"; _pm_learn_ok "$2" "$3" team-funnel`, 'sh', RESOLVE, `${learning}/machine/abc/events/team-funnel.jsonl`, other], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: home, PARADIGM_LEARNING_HOME: learning } }).status;
    expect(run(path.join(repo, '.learning'))).toBe(1);
    expect(run(path.join(home, 'learning'))).toBe(0);
  });
});
