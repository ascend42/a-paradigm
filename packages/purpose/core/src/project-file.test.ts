// @covers #project-file:refuses-outside-and-non-files
/**
 * The one way a project file is opened: a regular file whose real path is inside the project, no larger than the limit.
 * Every other file is refused with its path, never its content, and a named pipe never blocks.
 */
import { describe, it, expect, beforeEach, afterEach, vi, type TestContext } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { collectRefusals, openProjectFile, projectFileAccess, projectFileState, projectOf, ProjectFileRefusedError, readProjectText } from './project-file.js';
import { describeFile, spellingsOf } from './test-file-ids.js';

let outer: string;
let root: string;
const at = (rel: string) => path.join(root, rel);

/** Makes a link, or skips the test with the reason where this account may not make one (Windows without developer mode). */
function link(ctx: TestContext, target: string, file: string): void {
  try {
    fs.symlinkSync(target, file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EPERM') throw err;
    ctx.skip('this account may not make symbolic links');
  }
}

beforeEach(() => {
  outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'project-file-')));
  root = path.join(outer, 'proj');
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(outer, 'elsewhere'));
  fs.writeFileSync(path.join(outer, 'elsewhere', 'secret.txt'), 'secret text');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(outer, { recursive: true, force: true });
});

const states = async (file: string, max?: number) => {
  const { value, refusals } = await collectRefusals(async () => openProjectFile(file, root, max === undefined ? {} : { maxBytes: max }));
  return { state: value.state, named: refusals.map((r) => r.file) };
};

describe('openProjectFile', () => {
  it('reads a regular file, a link that stays inside the project, and a project reached through a link', (ctx) => {
    fs.writeFileSync(at('a.txt'), 'text é');
    link(ctx, at('a.txt'), at('sub/in.txt'));
    link(ctx, root, path.join(outer, 'via'));
    expect(openProjectFile(at('a.txt'), root), describeFile(at('a.txt'), root)).toMatchObject({ state: 'ok', text: 'text é' });
    expect(openProjectFile(at('sub/in.txt'), root), describeFile(at('sub/in.txt'), root)).toMatchObject({ state: 'ok', text: 'text é' });
    expect(openProjectFile(path.join(outer, 'via', 'a.txt'), path.join(outer, 'via')), describeFile(path.join(outer, 'via', 'a.txt'), path.join(outer, 'via'))).toMatchObject({ state: 'ok', text: 'text é' });
  });

  it('refuses a linked file, a file in a linked folder, and a path out of the project', async (ctx) => {
    link(ctx, path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
    link(ctx, path.join(outer, 'elsewhere'), at('ext'));
    for (const file of [at('link.txt'), at('ext/secret.txt'), at('../elsewhere/secret.txt')]) {
      expect(await states(file)).toEqual({ state: 'outside-root', named: [file] });
    }
  });

  it('a folder whose name only starts with the project name is outside', async () => {
    fs.mkdirSync(`${root}-other`);
    fs.writeFileSync(path.join(`${root}-other`, 'a.txt'), 'x');
    expect((await states(path.join(`${root}-other`, 'a.txt'))).state).toBe('outside-root');
  });

  it('reads an ordinary file and one in a folder', () => {
    fs.writeFileSync(at('a.txt'), 'text é');
    fs.writeFileSync(at('sub/b.txt'), 'b');
    expect(openProjectFile(at('a.txt'), root), describeFile(at('a.txt'), root)).toMatchObject({ state: 'ok', text: 'text é' });
    expect(openProjectFile(at('sub/b.txt'), root), describeFile(at('sub/b.txt'), root)).toMatchObject({ state: 'ok', text: 'b' });
  });

  it('a junction (a folder link anyone may make on Windows) is followed inside the project and refused out of it', async () => {
    fs.writeFileSync(at('sub/b.txt'), 'b');
    fs.symlinkSync(at('sub'), at('in'), 'junction');
    fs.symlinkSync(path.join(outer, 'elsewhere'), at('out'), 'junction');
    expect(openProjectFile(at('in/b.txt'), root), describeFile(at('in/b.txt'), root)).toMatchObject({ state: 'ok', text: 'b' });
    expect(await states(at('out/secret.txt')), describeFile(at('out/secret.txt'), root)).toEqual({ state: 'outside-root', named: [at('out/secret.txt')] });
  });

  it('a root in another spelling is the same project: letter case, 8.3 short name, full name', (ctx) => {
    fs.writeFileSync(at('a.txt'), 'a');
    // as the system gives the temp folder: on a GitHub Windows runner that is a short name (RUNNER~1)
    const spelled = spellingsOf(root);
    if (spelled.length === 0) ctx.skip('a folder has one spelling here (letter case counts, no short name)');
    for (const { how, dir } of spelled) {
      expect(openProjectFile(path.join(dir, 'a.txt'), dir), `${how}\n${describeFile(path.join(dir, 'a.txt'), dir)}`).toMatchObject({ state: 'ok', text: 'a' });
      if (process.platform !== 'win32') continue;
      expect(openProjectFile(at('a.txt'), dir), `root in ${how}\n${describeFile(at('a.txt'), dir)}`).toMatchObject({ state: 'ok', text: 'a' });
      expect(openProjectFile(path.join(outer, 'elsewhere', 'secret.txt'), dir), how).toMatchObject({ state: 'outside-root' });
    }
  });

  it('a file named like a Windows device is a plain name in the project, never the device', async () => {
    for (const name of ['NUL', 'CON', 'COM1.txt']) expect(await states(at(name)), name).toEqual({ state: 'missing', named: [] });
  }, 5_000);

  it('refuses a folder', async () => {
    expect(await states(at('sub'))).toEqual({ state: 'not-regular', named: [at('sub')] });
  });

  // Windows has no named pipe inside a folder: they live under \\.\pipe
  it.skipIf(process.platform === 'win32')('refuses a named pipe, and returns at once', async () => {
    expect(spawnSync('mkfifo', [at('pipe')]).status).toBe(0);
    expect(await states(at('pipe'))).toEqual({ state: 'not-regular', named: [at('pipe')] });
  }, 5_000);

  it('refuses a file over the limit, reads one that is exactly at it, and reports no missing file', async () => {
    fs.writeFileSync(at('ten.txt'), '0123456789');
    expect((await states(at('ten.txt'), 9)).state).toBe('too-large');
    expect(await states(at('ten.txt'), 10)).toEqual({ state: 'ok', named: [] });
    expect(await states(at('none.txt'))).toEqual({ state: 'missing', named: [] });
  });
});

describe('what a refusal says', () => {
  it('outside a check it is one warning with the path and never the content; the reader throws the same words', (ctx) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    link(ctx, path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
    expect(() => readProjectText(at('link.txt'), root)).toThrow(ProjectFileRefusedError);
    expect(() => readProjectText(at('link.txt'), root)).toThrow(/link\.txt is outside the project/);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(at('link.txt'));
    expect(String(warn.mock.calls[0][0])).not.toContain('secret text');
  });

  it('two checks at once each get only their own refusals', async () => {
    fs.mkdirSync(at('one'));
    fs.mkdirSync(at('two'));
    const run = (name: string) => collectRefusals(async () => {
      await new Promise((r) => setTimeout(r, 1));
      openProjectFile(at(name), root);
      openProjectFile(at(name), root);
    });
    const [one, two] = await Promise.all([run('one'), run('two')]);
    expect(one.refusals.map((r) => r.file)).toEqual([at('one')]);
    expect(two.refusals.map((r) => r.file)).toEqual([at('two')]);
  });
});

describe('the helpers beside the reader', () => {
  it('projectFileState answers where the file is without opening it', (ctx) => {
    fs.writeFileSync(at('a.txt'), 'x');
    link(ctx, path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
    expect(projectFileState(at('a.txt'), root)).toEqual({ state: 'found', file: at('a.txt') });
    expect(projectFileState(at('link.txt'), root)).toEqual({ state: 'outside-root' });
    expect(projectFileState(at('sub'), root)).toEqual({ state: 'unreadable' });
    expect(projectFileState(at('none'), root)).toEqual({ state: 'missing' });
  });

  it('a linked folder may not be walked, and the refusal is reported only when the project names it', async (ctx) => {
    link(ctx, path.join(outer, 'elsewhere'), at('ext'));
    const access = projectFileAccess(root);
    const { value, refusals } = await collectRefusals(async () => [access.mayWalk(at('sub')), access.mayWalk(at('ext')), access.mayWalk(at('none'))]);
    expect(value).toEqual([true, false, true]);
    expect(refusals).toEqual([]);
    expect((await collectRefusals(async () => access.mayWalk(at('ext'), true))).refusals.map((r) => r.file)).toEqual([at('ext')]);
  });

  it('projectOf holds a path inside the project to it, and leaves one the caller keeps elsewhere', () => {
    expect(projectOf(at('.paradigm/x.json'), root)).toBe(root);
    expect(projectOf(path.join(outer, 'home', 'x.json'), root)).toBeNull();
  });
});
