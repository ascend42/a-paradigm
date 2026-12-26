// @covers #project-file:refuses-outside-and-non-files
/**
 * The one way a project file is opened: a regular file whose real path is inside the project, no larger than the limit.
 * Every other file is refused with its path, never its content, and a named pipe never blocks.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { collectRefusals, openProjectFile, projectFileAccess, projectFileState, projectOf, ProjectFileRefusedError, readProjectText } from './project-file.js';

let outer: string;
let root: string;
const at = (rel: string) => path.join(root, rel);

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
  it('reads a regular file, a link that stays inside the project, and a project reached through a link', () => {
    fs.writeFileSync(at('a.txt'), 'text é');
    fs.symlinkSync(at('a.txt'), at('sub/in.txt'));
    fs.symlinkSync(root, path.join(outer, 'via'));
    expect(openProjectFile(at('a.txt'), root)).toMatchObject({ state: 'ok', text: 'text é' });
    expect(openProjectFile(at('sub/in.txt'), root)).toMatchObject({ state: 'ok', text: 'text é' });
    expect(openProjectFile(path.join(outer, 'via', 'a.txt'), path.join(outer, 'via'))).toMatchObject({ state: 'ok', text: 'text é' });
  });

  it('refuses a linked file, a file in a linked folder, and a path out of the project', async () => {
    fs.symlinkSync(path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
    fs.symlinkSync(path.join(outer, 'elsewhere'), at('ext'));
    for (const file of [at('link.txt'), at('ext/secret.txt'), at('../elsewhere/secret.txt')]) {
      expect(await states(file)).toEqual({ state: 'outside-root', named: [file] });
    }
  });

  it('a folder whose name only starts with the project name is outside', async () => {
    fs.mkdirSync(`${root}-other`);
    fs.writeFileSync(path.join(`${root}-other`, 'a.txt'), 'x');
    expect((await states(path.join(`${root}-other`, 'a.txt'))).state).toBe('outside-root');
  });

  it('refuses a folder and a named pipe, and returns at once', async () => {
    expect(spawnSync('mkfifo', [at('pipe')]).status).toBe(0);
    expect(await states(at('sub'))).toEqual({ state: 'not-regular', named: [at('sub')] });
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
  it('outside a check it is one warning with the path and never the content; the reader throws the same words', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fs.symlinkSync(path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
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
  it('projectFileState answers where the file is without opening it', () => {
    fs.writeFileSync(at('a.txt'), 'x');
    fs.symlinkSync(path.join(outer, 'elsewhere', 'secret.txt'), at('link.txt'));
    expect(projectFileState(at('a.txt'), root)).toEqual({ state: 'found', file: at('a.txt') });
    expect(projectFileState(at('link.txt'), root)).toEqual({ state: 'outside-root' });
    expect(projectFileState(at('sub'), root)).toEqual({ state: 'unreadable' });
    expect(projectFileState(at('none'), root)).toEqual({ state: 'missing' });
  });

  it('a linked folder may not be walked, and the refusal is reported only when the project names it', async () => {
    fs.symlinkSync(path.join(outer, 'elsewhere'), at('ext'));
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
