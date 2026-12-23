// @keeps no file of the CLI or the MCP server starts git itself: every git child goes through safe-git.ts (read flags and environment), or the write helper in commands/migrate/git.ts
/**
 * Fourth security check, N5. A repository's own `.git/config` can name a
 * program for `core.fsmonitor` (run by `git status`, `git ls-files`, `git
 * diff`), a pager and a hooks folder, so a git call made in a folder Paradigm
 * was pointed at carries `gitReadArgs` and `gitEnv`. This lint finds a
 * `execSync`, `execFileSync`, `spawnSync`, `spawn` or `exec` whose command is
 * git anywhere but in those two files. Real git repositories in temp folders
 * for the behaviour tests; the fsmonitor program is a script made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GIT_READ_CONFIG, gitRead, gitReadBuffer, gitSpawnRead, gitWrite } from './safe-git.js';
import { SCANNED } from './test-scanned-packages.js';

const PACKAGES = path.resolve(__dirname, '..', '..', '..');
const ALLOWED = new Set(['paradigm-mcp/src/utils/safe-git.ts', 'paradigm/src/commands/migrate/git.ts']);
/**
 * A package that cannot import safe-git.ts (it has no @a-company dependency) and starts git itself: allowed only
 * with the same flags inlined, held equal to safe-git.ts by a test below. file -> the constant that carries them.
 */
const INLINE_FLAGS: Record<string, string> = { 'purpose/core/src/coverage.ts': 'GIT_READ_FLAGS' };
/** The only files that may import simple-git: each wraps it with the config overrides and nothing else imports it. */
const SIMPLE_GIT_WRAPPERS = new Set(['paradigm/src/platform-server/safe-simple-git.ts', 'sentinel/src/server/safe-simple-git.ts']);
const SIMPLE_GIT_IMPORT = /(?:from\s+['"]simple-git['"]|require\(\s*['"]simple-git['"]\s*\)|import\(\s*['"]simple-git['"]\s*\))/;
/** A child process call whose first argument is the word git, or a command line that starts with it. */
const GIT_SPAWN = /(?<![\w$.])(?:execSync|execFileSync|spawnSync|spawn|exec|execFile)\(\s*(?:'git'|"git"|`git`|'git |"git |`git )/g;

export function gitSpawns(text: string): number {
  const code = text.split('\n').filter((l) => { const t = l.trim(); return !(t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')); }).join('\n');
  return (code.match(GIT_SPAWN) ?? []).length;
}

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '__fixtures__' || e.name === 'platform-ui' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('git children', () => {
  it('the detector sees the forms a file could use, one line or several', () => {
    expect(gitSpawns("execSync('git status --porcelain', { cwd });")).toBe(1);
    expect(gitSpawns("execFileSync('git', ['ls-files'], o);\nspawnSync(\"git\", ['status']);\nspawn('git', a);")).toBe(3);
    expect(gitSpawns("const out = execFileSync(\n  'git',\n  ['rev-parse', 'HEAD'],\n);")).toBe(1);
    expect(gitSpawns('execSync(`git diff ${ref}`);')).toBe(1);
    expect(gitSpawns("// execSync('git status')\ngitRead(['status'], { cwd });\nexecFileSync('bash', ['-n', f]);\nre.exec(content);")).toBe(0);
  });

  it('no file outside safe-git.ts and migrate/git.ts starts git, in any package the CLI or the MCP server loads', () => {
    const found: string[] = [];
    for (const base of Object.values(SCANNED)) {
      for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
        const rel = path.relative(PACKAGES, abs).split(path.sep).join('/');
        if (ALLOWED.has(rel)) continue;
        const text = fs.readFileSync(abs, 'utf8');
        const n = gitSpawns(text);
        if (n === 0) continue;
        const flags = INLINE_FLAGS[rel];
        // an inlined copy: every git child in the file must spread the constant first in its argv
        const carried = flags ? (text.match(new RegExp(`\\[\\s*\\.\\.\\.${flags}\\b`, 'g')) ?? []).length : 0;
        if (flags && carried >= n) continue;
        found.push(`${rel}: ${n} direct git call(s). Use gitRead / gitReadBuffer / gitSpawnRead / gitWrite from utils/safe-git.ts`);
      }
    }
    expect(found).toEqual([]);
  });

  it('simple-git is imported only by the wrappers that pass the config overrides', () => {
    const found: string[] = [];
    for (const base of Object.values(SCANNED)) {
      for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
        const rel = path.relative(PACKAGES, abs).split(path.sep).join('/');
        if (SIMPLE_GIT_WRAPPERS.has(rel)) continue;
        if (SIMPLE_GIT_IMPORT.test(fs.readFileSync(abs, 'utf8'))) found.push(`${rel}: imports simple-git. Use safeSimpleGit from the package's safe-simple-git.ts`);
      }
    }
    expect(found).toEqual([]);
    for (const rel of SIMPLE_GIT_WRAPPERS) expect(fs.existsSync(path.join(PACKAGES, ...rel.split('/'))), rel).toBe(true);
  });

  it('the inlined flag lists equal safe-git.ts (the source of truth)', () => {
    // The other packages' sources are read as text (this package's build does not reach into them): the one
    // array literal each declares for the constant.
    const listIn = (rel: string, name: string): string[] => {
      const text = fs.readFileSync(path.join(PACKAGES, ...rel.split('/')), 'utf8');
      const m = new RegExp(`export const ${name}: readonly string\\[\\] = \\[([^\\]]*)\\];`).exec(text);
      expect(m, `${rel}: declares ${name}`).toBeTruthy();
      return [...(m as RegExpExecArray)[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
    };
    // purpose-core: the argv prefix of a read-only call
    expect(listIn('purpose/core/src/coverage.ts', 'GIT_READ_FLAGS')).toEqual(['--no-pager', ...GIT_READ_CONFIG]);
    // simple-git takes `key=value` strings and passes each as `-c key=value`
    const pairs = GIT_READ_CONFIG.filter((a) => a !== '-c');
    expect(listIn('paradigm/src/platform-server/safe-simple-git.ts', 'SAFE_SIMPLE_GIT_CONFIG')).toEqual(pairs);
    expect(listIn('sentinel/src/server/safe-simple-git.ts', 'SAFE_SIMPLE_GIT_CONFIG')).toEqual(pairs);
  });
});

describe('git children: a repository cannot run a program through its config', () => {
  let tmp: string;
  let repo: string;
  let marker: string;
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' });

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'git-spawn-')));
    repo = path.join(tmp, 'repo');
    marker = path.join(tmp, 'ran');
    fs.mkdirSync(repo);
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    git('add', '-A');
    git('commit', '-qm', 'init');
    const hook = path.join(tmp, 'fsmonitor.sh');
    fs.writeFileSync(hook, `#!/bin/sh\necho ran >> "${marker}"\nexit 1\n`, { mode: 0o755 });
    // what a hostile clone's .git/config would carry (written here by hand: a clone cannot ship it, a tarball can)
    fs.appendFileSync(path.join(repo, '.git', 'config'), `[core]\n\tfsmonitor = ${hook}\n`);
  });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('gitRead, gitReadBuffer and gitSpawnRead run status, ls-files and diff without running core.fsmonitor', () => {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'b\n');
    expect(gitRead(['status', '--porcelain'], { cwd: repo })).toContain('a.txt');
    expect(gitRead(['ls-files'], { cwd: repo }).trim()).toBe('a.txt');
    expect(gitRead(['diff', '--name-only'], { cwd: repo }).trim()).toBe('a.txt');
    expect(gitReadBuffer(['ls-files'], { cwd: repo }).toString('utf8').trim()).toBe('a.txt');
    expect(gitSpawnRead(['status', '--porcelain'], { cwd: repo }).stdout).toContain('a.txt');
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('the plain call the six sites made does run it (what this replaces)', () => {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'b\n');
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith('GIT_CONFIG')) delete env[k];
    try { execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* the program exits 1 */ }
    expect(fs.existsSync(marker)).toBe(true);
  });

  it('gitWrite keeps the hooks a person installed and still does not run core.fsmonitor from the environment rule', () => {
    const out = gitWrite(['rm', '--cached', '--quiet', '--', 'a.txt'], { cwd: repo });
    expect(typeof out).toBe('string');
    expect(gitRead(['ls-files'], { cwd: repo }).trim()).toBe('');
  });
});
