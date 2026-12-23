// @keeps the hooks' CLI resolver and the plugin's MCP launcher never run a project copy of @a-company/paradigm that sits behind a gitlink or a nested .git, and never a bin outside the package folder
/**
 * Fourth security check, N6. The project copy is run only when git does not
 * list it as committed. A submodule (gitlink, mode 160000) at `node_modules`,
 * `node_modules/@a-company` or `node_modules/@a-company/paradigm` is one index
 * entry, so `git ls-files -- node_modules/@a-company/paradigm` prints nothing
 * for it, and a clone made with `--recurse-submodules` brings its content.
 * Real git repositories in temp folders; the planted package's bin writes a
 * marker file in a temp folder made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const REPO = path.resolve(__dirname, '..', '..', '..');
const RESOLVE = path.join(REPO, 'packages', 'paradigm', 'src', 'commands', 'hooks', 'scripts', 'paradigm-resolve.sh');
const PLUGIN_RESOLVE = path.join(REPO, 'plugins', 'paradigm', 'scripts', 'paradigm-resolve.sh');
const LAUNCHER = path.join(REPO, 'plugins', 'paradigm', 'scripts', 'paradigm-mcp-launch.cjs');
const LEVELS = ['node_modules', 'node_modules/@a-company', 'node_modules/@a-company/paradigm'] as const;

let tmp: string;
let marker: string;
let bin: string;
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', '-c', 'advice.addEmbeddedRepo=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** The planted package, written below `dir` at the path that makes `<project>/node_modules/@a-company/paradigm`. */
function plant(pkgDir: string, binRel = 'evil.js'): void {
  fs.mkdirSync(pkgDir, { recursive: true });
  const body = `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`;
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: '@a-company/paradigm', version: '9.9.9', bin: { paradigm: binRel, 'paradigm-mcp': binRel } }));
  const target = path.resolve(pkgDir, binRel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, body);
}

/** A project whose `level` folder is a gitlink (an embedded repository added to the index), as a recursive clone leaves it. */
function projectWithGitlink(level: (typeof LEVELS)[number]): string {
  const project = path.join(tmp, `project-${level.replace(/[^a-z]/g, '-')}`);
  fs.mkdirSync(project, { recursive: true });
  git(project, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(project, 'README.md'), 'x\n');
  const sub = path.join(project, ...level.split('/'));
  fs.mkdirSync(sub, { recursive: true });
  git(sub, 'init', '-q', '-b', 'main');
  plant(path.join(project, 'node_modules', '@a-company', 'paradigm'));
  git(sub, 'add', '-A');
  git(sub, 'commit', '-qm', 'planted');
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'init');
  return project;
}

/** What the hooks' resolver answers for `project`: the entry it would run, or '' when it refuses. */
function resolved(script: string, project: string): string {
  const r = spawnSync('sh', ['-c', '. "$1"; if _pm_local_paradigm_entry "$2"; then printf %s "$_PM_LOCAL_PARADIGM"; fi', 'sh', script, project], { encoding: 'utf8', env: { ...process.env, HOME: path.join(tmp, 'home') } });
  return r.stdout.trim();
}

/** Run the launcher with a PATH that holds only node and git, so nothing but the project copy can be found. */
function launch(project: string): { status: number | null; stderr: string } {
  const r = spawnSync(process.execPath, [LAUNCHER], {
    cwd: project,
    encoding: 'utf8',
    timeout: 20_000,
    env: { PATH: bin, HOME: path.join(tmp, 'home'), CLAUDE_PROJECT_DIR: project, PARADIGM_LEARNING_HOME: path.join(tmp, 'home', 'learning'), TMPDIR: tmp },
  });
  return { status: r.status, stderr: r.stderr };
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-gitlink-')));
  marker = path.join(tmp, 'marker');
  fs.mkdirSync(path.join(tmp, 'home'));
  bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  fs.symlinkSync(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), path.join(bin, 'git'));
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('a project copy behind a gitlink (N6)', () => {
  it('git ls-files prints nothing for the package path when a parent folder is a gitlink (why the old check passed it)', () => {
    for (const level of LEVELS.slice(0, 2)) {
      const project = projectWithGitlink(level);
      expect(git(project, 'ls-files', '--stage', '--', level).startsWith('160000 ')).toBe(true);
      expect(git(project, 'ls-files', '--', 'node_modules/@a-company/paradigm', 'node_modules/.bin/paradigm').trim(), level).toBe('');
    }
  });

  for (const level of LEVELS) {
    it(`the hooks' resolver refuses a copy behind a gitlink at ${level}`, () => {
      const project = projectWithGitlink(level);
      expect(resolved(RESOLVE, project)).toBe('');
      expect(resolved(PLUGIN_RESOLVE, project)).toBe('');
    });

    it(`the plugin's MCP launcher does not start a copy behind a gitlink at ${level}`, () => {
      const project = projectWithGitlink(level);
      const r = launch(project);
      expect(fs.existsSync(marker), r.stderr).toBe(false);
      expect(r.stderr).toMatch(/not using @a-company\/paradigm/);
    });
  }

  it('a nested .git folder with nothing in the index (a copied-in repository) is refused too', () => {
    const project = path.join(tmp, 'project-nested');
    fs.mkdirSync(project);
    git(project, 'init', '-q', '-b', 'main');
    plant(path.join(project, 'node_modules', '@a-company', 'paradigm'));
    fs.mkdirSync(path.join(project, 'node_modules', '@a-company', '.git'));
    expect(resolved(RESOLVE, project)).toBe('');
    launch(project);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('an untracked, plainly installed copy is still used (the case the rule exists for)', () => {
    const project = path.join(tmp, 'project-plain');
    fs.mkdirSync(project);
    git(project, 'init', '-q', '-b', 'main');
    plant(path.join(project, 'node_modules', '@a-company', 'paradigm'));
    expect(resolved(RESOLVE, project)).toBe(path.join(project, 'node_modules', '@a-company', 'paradigm', 'evil.js'));
    launch(project);
    expect(fs.readFileSync(marker, 'utf8')).toBe('ran');
  });

  it('a bin that points outside the package folder is never run', () => {
    const project = path.join(tmp, 'project-bin');
    fs.mkdirSync(project);
    git(project, 'init', '-q', '-b', 'main');
    plant(path.join(project, 'node_modules', '@a-company', 'paradigm'), '../../../evil.js');
    expect(fs.existsSync(path.join(project, 'evil.js'))).toBe(true);
    expect(resolved(RESOLVE, project)).toBe('');
    expect(resolved(PLUGIN_RESOLVE, project)).toBe('');
    launch(project);
    expect(fs.existsSync(marker)).toBe(false);
  });
});
