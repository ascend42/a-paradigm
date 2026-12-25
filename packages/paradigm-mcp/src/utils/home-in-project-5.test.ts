// @keeps a learning home that lies inside a project is not a Paradigm home: a write with no root is refused there, and the id registry is not written into the repository
/**
 * Fifth security check, I. `$PARADIGM_LEARNING_HOME` was accepted as a home
 * wherever it pointed, so a rootless writer (the id registry) wrote into a
 * repository when the variable named a folder inside one. HOME and every
 * other folder here are temp folders made by the test.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { NO_HOME_OUTSIDE_PROJECT, UnsafePathError, homeInsideProject, paradigmHomes, stateBaseOf, writeStateFile } from './safe-write.js';
import { confirmRepoId, repoIdRegistryFile, resetRepoIdCache } from './repo-id.js';
import { machineHomeOrNull } from './session-state.js';
import { LearningHomeError, pathFor } from './learning-stores.js';

let tmp: string;
let home: string;
let repo: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'home-in-project-')));
  home = path.join(tmp, 'home');
  repo = path.join(home, 'work', 'repo');
  fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'project: demo\n');
  fs.mkdirSync(path.join(repo, '.gnomon'));
  fs.writeFileSync(path.join(repo, '.gnomon', 'project.yaml'), 'repoId: demo-repo\n');
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.XDG_STATE_HOME;
  resetRepoIdCache();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetRepoIdCache();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('a learning home inside a project', () => {
  it('the id registry is not written to <repo>/<home>/repo-ids.json', () => {
    process.env.PARADIGM_LEARNING_HOME = path.join(repo, '.learning');
    expect(repoIdRegistryFile()).toBe(path.join(repo, '.learning', 'repo-ids.json'));
    expect(confirmRepoId(repo)).toBe(false);
    expect(fs.existsSync(path.join(repo, '.learning'))).toBe(false);
  });

  it('is not one of the Paradigm homes, and a rootless write there is refused with the one message', () => {
    process.env.PARADIGM_LEARNING_HOME = path.join(repo, 'deep', 'er', 'learning');
    expect(homeInsideProject(process.env.PARADIGM_LEARNING_HOME)).toBe(repo);
    expect(paradigmHomes()).not.toContain(process.env.PARADIGM_LEARNING_HOME);
    const file = path.join(process.env.PARADIGM_LEARNING_HOME, 'x.json');
    expect(stateBaseOf(file)).toBeNull();
    expect(() => writeStateFile(file, '{}')).toThrow(UnsafePathError);
    expect(() => writeStateFile(file, '{}')).toThrow(NO_HOME_OUTSIDE_PROJECT);
    expect(fs.existsSync(path.join(repo, 'deep'))).toBe(false);
  });

  it('a project marked by .git (a folder, or a worktree file) counts, and so does a link into one', () => {
    const gitRepo = path.join(home, 'src', 'g');
    fs.mkdirSync(path.join(gitRepo, '.git'), { recursive: true });
    process.env.PARADIGM_LEARNING_HOME = path.join(gitRepo, 'state');
    expect(homeInsideProject(process.env.PARADIGM_LEARNING_HOME)).toBe(gitRepo);
    const wt = path.join(home, 'src', 'wt');
    fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, '.git'), 'gitdir: elsewhere\n');
    process.env.PARADIGM_LEARNING_HOME = path.join(wt, 'state');
    expect(homeInsideProject(process.env.PARADIGM_LEARNING_HOME)).toBe(wt);
    // by real path: a link outside any project that points into one
    fs.mkdirSync(path.join(repo, 'inner'));
    fs.symlinkSync(path.join(repo, 'inner'), path.join(home, 'lh'));
    process.env.PARADIGM_LEARNING_HOME = path.join(home, 'lh');
    expect(homeInsideProject(process.env.PARADIGM_LEARNING_HOME)).toBe(repo);
    expect(paradigmHomes()).not.toContain(path.join(home, 'lh'));
  });

  it('the top of a git repository with no Paradigm config is a home (a backup kept in git); a Paradigm project at its own top is not (9.0.1)', () => {
    const backup = path.join(home, 'src', 'backup');
    fs.mkdirSync(path.join(backup, '.git'), { recursive: true });
    process.env.PARADIGM_LEARNING_HOME = backup;
    expect(homeInsideProject(backup)).toBeNull();
    expect(paradigmHomes()).toContain(backup);
    expect(() => writeStateFile(path.join(backup, 'x.json'), '{}')).not.toThrow();
    // a Paradigm project at its own top: refused even without a .git
    process.env.PARADIGM_LEARNING_HOME = repo;
    expect(homeInsideProject(repo)).toBe(repo);
  });

  it('the session state and the learning stores make the same judgment (one function)', () => {
    const other = path.join(home, 'work', 'other');
    fs.mkdirSync(path.join(other, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(other, '.paradigm', 'config.yaml'), 'project: other\n');
    // the learning home is inside `repo`; asked about ANOTHER project, it is still not a home
    process.env.PARADIGM_LEARNING_HOME = path.join(repo, '.learning');
    expect(machineHomeOrNull(other)).toBeNull();
    expect(machineHomeOrNull(repo)).toBeNull();
    expect(() => pathFor('team-funnel', 'machine', other)).toThrow(LearningHomeError);
  });

  it('a learning home outside every project is a home, a .git in the user home itself does not make it a project', () => {
    fs.mkdirSync(path.join(home, '.git'));
    process.env.PARADIGM_LEARNING_HOME = path.join(home, 'learning');
    expect(homeInsideProject(process.env.PARADIGM_LEARNING_HOME)).toBeNull();
    expect(paradigmHomes()).toContain(path.join(home, 'learning'));
    writeStateFile(path.join(home, 'learning', 'x.json'), '{}');
    expect(fs.readFileSync(path.join(home, 'learning', 'x.json'), 'utf8')).toBe('{}');
    expect(machineHomeOrNull(repo)).not.toBeNull();
    // the default home is never judged by this rule
    delete process.env.PARADIGM_LEARNING_HOME;
    fs.mkdirSync(path.join(home, '.paradigm', '.git'), { recursive: true });
    expect(paradigmHomes()).toContain(path.join(home, '.paradigm'));
  });
});
