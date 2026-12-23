// @keeps a write under a project needs its root and is refused without one; a path in the Paradigm home needs none, and a home folder that is itself a symbolic link works while a link below it is refused
/**
 * Fourth security check: N7 (no base is guessed from folder names), N3 (a
 * symlinked `~/.paradigm`, `$PARADIGM_LEARNING_HOME` or `~/.claude/skills`
 * works), L7 of the third look (exclusive placement is one step). HOME and
 * PARADIGM_LEARNING_HOME are temp folders made here; every link target is one too.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import {
  UnsafePathError,
  appendStateFile,
  paradigmHomes,
  removeStateFile,
  safeCopyFile,
  safeMkdirAt,
  safeRemoveDir,
  safeRename,
  stateBaseOf,
  writeStateFile,
} from './safe-write.js';
import { writeUniqueRecord } from './unique-record.js';
import { confirmRepoId, readRepoIdRegistry, repoIdRegistryFile, repoIdStanding, resetRepoIdCache } from './repo-id.js';
import * as yaml from 'js-yaml';
import { appendLearningRows, pathFor } from './learning-stores.js';
import { writeSkill, skillRootFor, resolveSkill } from './skill-loader.js';
import { projectSkill } from './skill-projector.js';

let tmp: string;
let home: string;
let realParadigm: string;
let root: string;
let victim: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-roots-')));
  home = path.join(tmp, 'home');
  realParadigm = path.join(tmp, 'elsewhere', 'paradigm-home');
  root = path.join(tmp, 'project');
  victim = path.join(tmp, 'victim');
  for (const d of [home, realParadigm, path.join(root, '.paradigm'), victim]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'keep\n');
  // the person's own setup: ~/.paradigm is a symbolic link to a folder elsewhere
  fs.symlinkSync(realParadigm, path.join(home, '.paradigm'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.PARADIGM_LEARNING_HOME;
  delete process.env.XDG_STATE_HOME;
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('N7: the root is required under a project', () => {
  it('every helper refuses a project path given no root, and nothing is made', () => {
    const file = path.join(root, '.paradigm', 'events', 'x.jsonl');
    expect(() => writeStateFile(file, 'x')).toThrow(/no root was given/);
    expect(() => appendStateFile(file, 'x\n')).toThrow(/no root was given/);
    expect(() => safeMkdirAt(path.dirname(file))).toThrow(/no root was given/);
    expect(() => safeRename(file, `${file}.b`)).toThrow(/no root was given/);
    expect(() => removeStateFile(file)).toThrow(/no root was given/);
    expect(() => safeRemoveDir(path.dirname(file))).toThrow(/no root was given/);
    expect(() => safeCopyFile(path.join(victim, 'keep.txt'), file, { root })).toThrow(UnsafePathError);
    expect(fs.existsSync(path.join(root, '.paradigm', 'events'))).toBe(false);
  });

  it('folder names decide nothing: a `paradigm` or `.paradigm` segment is not a base', () => {
    for (const p of [
      path.join(tmp, 'x', 'paradigm', 'state', 'a'),
      path.join(root, '.paradigm', 'a'),
      path.join(root, '.paradigm', 'nested', '.paradigm', 'a'),
      path.join(tmp, 'x', 'Library', 'Application Support', 'paradigm', 'state', 'a'),
    ]) {
      expect(stateBaseOf(p), p).toBeNull();
      expect(() => writeStateFile(p, 'x'), p).toThrow(/no root was given/);
    }
    expect(fs.existsSync(path.join(tmp, 'x'))).toBe(false);
  });

  it('with the root, a link at .paradigm itself is seen (two .paradigm segments no longer hide it)', () => {
    fs.rmSync(path.join(root, '.paradigm'), { recursive: true });
    fs.mkdirSync(path.join(victim, 'nested', '.paradigm'), { recursive: true });
    fs.symlinkSync(victim, path.join(root, '.paradigm'));
    const file = path.join(root, '.paradigm', 'nested', '.paradigm', 'a.json');
    expect(() => writeStateFile(file, 'x', { root })).toThrow(/\.paradigm is a symbolic link/);
    expect(fs.readdirSync(path.join(victim, 'nested', '.paradigm'))).toEqual([]);
  });

  it('a root that does not hold the path does not excuse it: outside the root and outside the home is refused', () => {
    expect(() => writeStateFile(path.join(victim, 'made.txt'), 'x', { root })).toThrow(/no root was given|outside/);
    expect(removeStateFile(path.join(victim, 'keep.txt'), { root })).toBe(false);
    expect(safeRemoveDir(victim, { root })).toBe(false);
    expect(fs.readdirSync(victim)).toEqual(['keep.txt']);
  });
});

describe('N3: a home that is a symbolic link works; a link below it does not', () => {
  it('the homes are ~/.paradigm, the OS state folder and $PARADIGM_LEARNING_HOME', () => {
    expect(paradigmHomes()).toContain(path.join(home, '.paradigm'));
    process.env.PARADIGM_LEARNING_HOME = path.join(tmp, 'lh');
    expect(paradigmHomes()).toContain(path.join(tmp, 'lh'));
  });

  it('rootless writes under a symlinked ~/.paradigm land in the folder it points at', () => {
    const file = path.join(home, '.paradigm', 'projects', 'g-1', 'events', 'x.jsonl');
    appendStateFile(file, 'one\n');
    writeStateFile(path.join(home, '.paradigm', 'config.yaml'), 'a: 1\n', { mode: 0o600 });
    safeMkdirAt(path.join(home, '.paradigm', 'agents', 'x'));
    expect(fs.readFileSync(path.join(realParadigm, 'projects', 'g-1', 'events', 'x.jsonl'), 'utf8')).toBe('one\n');
    expect(fs.statSync(path.join(realParadigm, 'config.yaml')).mode & 0o777).toBe(0o600);
    expect(removeStateFile(file)).toBe(true);
    expect(safeRemoveDir(path.join(home, '.paradigm', 'agents', 'x'))).toBe(true);
  });

  it('a link BELOW the home base is still refused', () => {
    fs.symlinkSync(victim, path.join(realParadigm, 'agents'));
    expect(() => writeStateFile(path.join(home, '.paradigm', 'agents', 'x.agent'), 'x')).toThrow(/agents is a symbolic link/);
    fs.symlinkSync(path.join(victim, 'keep.txt'), path.join(realParadigm, 'config.yaml'));
    expect(() => writeStateFile(path.join(home, '.paradigm', 'config.yaml'), 'x')).toThrow(/symbolic link/);
    expect(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8')).toBe('keep\n');
    expect(fs.readdirSync(victim)).toEqual(['keep.txt']);
  });

  it('the id registry is written through a symlinked ~/.paradigm', () => {
    fs.mkdirSync(path.join(root, '.gnomon'));
    fs.writeFileSync(path.join(root, '.gnomon', 'project.yaml'), 'repoId: demo-repo\n');
    resetRepoIdCache();
    // reading the standing registers a first-seen id; confirming rewrites the registry
    expect(repoIdStanding(root)).toMatchObject({ supplied: 'demo-repo', state: 'registered' });
    expect(confirmRepoId(root)).toBe(true);
    const file = repoIdRegistryFile() as string;
    expect(file.startsWith(path.join(home, '.paradigm'))).toBe(true);
    expect(fs.realpathSync(file).startsWith(realParadigm)).toBe(true);
    expect(Object.keys(readRepoIdRegistry(file)?.ids ?? {})).toContain('demo-repo');
  });

  it('user-home learning rows are appended through a symlinked ~/.paradigm', () => {
    const file = appendLearningRows('promotion-decisions', root, [{ id: 'r1', home: 'user' }], { home: 'user' });
    expect(file.startsWith(path.join(home, '.paradigm'))).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toContain('"id":"r1"');
    expect(fs.realpathSync(file).startsWith(realParadigm)).toBe(true);
  });

  it('$PARADIGM_LEARNING_HOME given as a symbolic link works, and a link below it is refused', () => {
    const realLh = path.join(tmp, 'elsewhere', 'lh');
    fs.mkdirSync(realLh, { recursive: true });
    fs.symlinkSync(realLh, path.join(tmp, 'lh-link'));
    process.env.PARADIGM_LEARNING_HOME = path.join(tmp, 'lh-link');
    const file = appendLearningRows('promotion-decisions', root, [{ id: 'r2', home: 'user' }], { home: 'user' });
    expect(fs.realpathSync(file).startsWith(realLh)).toBe(true);
    const machine = pathFor('promotion-decisions', 'machine', root);
    appendStateFile(machine, '{}\n');
    expect(fs.realpathSync(machine).startsWith(realLh)).toBe(true);
    fs.symlinkSync(victim, path.join(realLh, 'planted'));
    expect(() => writeStateFile(path.join(tmp, 'lh-link', 'planted', 'x'), 'x')).toThrow(/planted is a symbolic link/);
    expect(fs.readdirSync(victim)).toEqual(['keep.txt']);
  });

  it('L8: paradigm skill project works when ~/.claude/skills is a symbolic link, and refuses a linked project .claude/skills', () => {
    const realSkills = path.join(tmp, 'elsewhere', 'skills');
    fs.mkdirSync(realSkills, { recursive: true });
    fs.mkdirSync(path.join(home, '.claude'));
    fs.symlinkSync(realSkills, path.join(home, '.claude', 'skills'));
    const globalDir = path.join(home, '.paradigm', 'skills');
    const dir = path.join(globalDir, 'demo-skill');
    fs.mkdirSync(dir, { recursive: true });
    const fm = { name: 'demo-skill', description: 'The demo-skill skill. Use when testing demo-skill.', metadata: { paradigm: { id: 'demo-skill', version: '1.0.0', steward: 'designer', trust: 'provisional', provenance: { source: 'authored', createdBy: 'designer' }, notebooks: ['designer/nb-a'], tools: { Read: 'host' }, triggers: { concepts: ['contrast'] } } } };
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\n${yaml.dump(fm)}---\n# Audit\n\n1. Inventory the tokens.\n2. Check contrast against WCAG thresholds.\n3. Report findings in a table.\n`);
    fs.mkdirSync(path.join(home, '.paradigm', 'agents', 'designer', 'notebooks'), { recursive: true });
    fs.writeFileSync(path.join(home, '.paradigm', 'agents', 'designer.agent'), 'id: designer\nrole: designer\n');
    fs.writeFileSync(path.join(home, '.paradigm', 'agents', 'designer', 'notebooks', 'nb-a.yaml'), 'id: nb-a\n');
    const env = { rootDir: root, homedir: home };
    const skill = resolveSkill('demo-skill', env);
    expect(skill).toBeTruthy();
    writeSkill(skill!, skillRootFor(skill!, root));
    const res = projectSkill('demo-skill', { env, target: 'user', allowProvisional: true });
    expect(res.message, res.message).toMatch(/projected/);
    expect(fs.existsSync(path.join(realSkills, 'pdg-demo-skill', 'SKILL.md'))).toBe(true);
    // a project's .claude/skills arrives with a clone: linked, it is refused
    fs.mkdirSync(path.join(root, '.claude'));
    fs.symlinkSync(victim, path.join(root, '.claude', 'skills'));
    let refused = '';
    try { refused = projectSkill('demo-skill', { env, target: 'project', allowProvisional: true }).message; } catch (e) { refused = (e as Error).message; }
    expect(refused).toMatch(/symbolic link/);
    expect(fs.readdirSync(victim)).toEqual(['keep.txt']);
  });
});

describe('L7 (third look): an exclusive write is one step', () => {
  it('never replaces an entry already at the name, a symbolic link included', () => {
    const dir = path.join(root, '.paradigm', 'records');
    fs.mkdirSync(dir, { recursive: true });
    fs.symlinkSync(path.join(victim, 'made.yaml'), path.join(dir, 'R-1.yaml')); // dangling
    expect(() => writeStateFile(path.join(dir, 'R-1.yaml'), 'x', { root, exclusive: true })).toThrow(/EEXIST/);
    expect(fs.existsSync(path.join(victim, 'made.yaml'))).toBe(false);
    writeStateFile(path.join(dir, 'R-2.yaml'), 'first\n', { root, exclusive: true });
    expect(() => writeStateFile(path.join(dir, 'R-2.yaml'), 'second\n', { root, exclusive: true })).toThrow(/EEXIST/);
    expect(fs.readFileSync(path.join(dir, 'R-2.yaml'), 'utf8')).toBe('first\n');
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('two processes writing unique records at once never share an id and never lose a record', () => {
    const dir = path.join(root, '.paradigm', 'records');
    const script = path.join(tmp, 'writer.mjs');
    const here = path.dirname(new URL(import.meta.url).pathname);
    fs.writeFileSync(script, [
      `import { writeUniqueRecord } from ${JSON.stringify(path.join(here, 'unique-record.ts'))};`,
      'const [dir, root, who] = process.argv.slice(2);',
      'const ids = [];',
      // every writer draws the same ids in the same order, so each one is contended
      'for (let i = 0; i < 40; i++) ids.push(writeUniqueRecord(dir, (s) => `R-${i}${s}`, (id) => `${who} ${id}\\n`, ".yaml", root));',
      'process.stdout.write(JSON.stringify(ids));',
    ].join('\n'));
    const tsx = path.resolve(here, '..', '..', '..', '..', 'node_modules', '.bin', 'tsx');
    const run = (who: string) => new Promise<string[]>((resolve, reject) => {
      const { spawn } = require('child_process') as typeof import('child_process');
      const child = spawn(tsx, [script, dir, root, who], { env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = '';
      child.stdout.on('data', (d: Buffer) => { out += d; });
      child.stderr.on('data', (d: Buffer) => { err += d; });
      child.on('close', (code: number) => (code === 0 ? resolve(JSON.parse(out) as string[]) : reject(new Error(err))));
    });
    return Promise.all([run('a'), run('b')]).then(([a, b]) => {
      expect(a).toHaveLength(40);
      expect(b).toHaveLength(40);
      expect(new Set([...a, ...b]).size).toBe(80);
      for (const id of a) expect(fs.readFileSync(path.join(dir, `${id}.yaml`), 'utf8')).toBe(`a ${id}\n`);
      for (const id of b) expect(fs.readFileSync(path.join(dir, `${id}.yaml`), 'utf8')).toBe(`b ${id}\n`);
      expect(fs.readdirSync(dir).filter((n) => n.endsWith('.yaml'))).toHaveLength(80);
    });
  }, 60_000);

  it('the in-process writer still finds the next free id', () => {
    const dir = path.join(root, '.paradigm', 'records');
    const ids = [1, 2, 3].map(() => writeUniqueRecord(dir, (s) => `R${s}`, (id) => `${id}\n`, '.yaml', root));
    expect(new Set(ids).size).toBe(3);
    expect(spawnSync('true').status === 0 || process.platform === 'win32').toBe(true);
  });
});
