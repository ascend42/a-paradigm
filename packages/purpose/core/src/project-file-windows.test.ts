// @covers #project-file:refuses-outside-and-non-files
/**
 * What #project-file does differently on Windows, held on every system: process.platform is set to win32, and lstat gives
 * another volume number than the open file, as Windows may. project-file.test.ts runs on a real Windows machine
 * (paradigm-plugin-windows.yml).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { insideFolder, isStillNamed, openProjectFile } from './project-file.js';
import { spellingsOf } from './test-file-ids.js';

const sim = vi.hoisted(() => ({ lstatDev: 0n, afterOpen: null as null | (() => void) }));
vi.mock('fs', async (original) => {
  const real = await original<typeof import('fs')>();
  return {
    ...real,
    lstatSync: ((file: fs.PathLike, opts?: { bigint?: boolean }) => {
      const st = real.lstatSync(file, opts as { bigint: true });
      if (sim.lstatDev !== 0n) Object.assign(st, { dev: opts?.bigint ? st.dev + sim.lstatDev : Number(st.dev) + Number(sim.lstatDev) });
      return st;
    }) as typeof real.lstatSync,
    openSync: ((...args: Parameters<typeof real.openSync>) => {
      const fd = real.openSync(...args);
      const then = sim.afterOpen;
      sim.afterOpen = null;
      then?.();
      return fd;
    }) as typeof real.openSync,
  };
});

let outer: string;
let root: string;
const platform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;
const at = (rel: string) => path.join(root, rel);

beforeEach(() => {
  outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'project-file-win-')));
  root = path.join(outer, 'proj');
  fs.mkdirSync(root);
  fs.writeFileSync(at('a.txt'), 'mine');
  fs.writeFileSync(path.join(outer, 'secret.txt'), 'secret text');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
});
afterEach(() => {
  sim.lstatDev = 0n;
  sim.afterOpen = null;
  Object.defineProperty(process, 'platform', platform);
  vi.restoreAllMocks();
  fs.rmSync(outer, { recursive: true, force: true });
});

describe('the open file is still the one the path names', () => {
  it('is read when lstat gives another volume number than the open file', () => {
    sim.lstatDev = 1n << 40n;
    expect(openProjectFile(at('a.txt'), root)).toMatchObject({ state: 'ok', text: 'mine' });
  });

  it.each([
    ['another file', () => fs.renameSync(path.join(outer, 'secret.txt'), at('a.txt'))],
    ['a link to another file', () => { fs.rmSync(at('a.txt')); fs.symlinkSync(path.join(outer, 'secret.txt'), at('a.txt')); }],
    ['a link to the same file', () => { fs.renameSync(at('a.txt'), path.join(outer, 'moved.txt')); fs.symlinkSync(path.join(outer, 'moved.txt'), at('a.txt')); }],
    ['nothing', () => fs.rmSync(at('a.txt'))],
  ])('is refused when %s took its place after the open', (_what, swap) => {
    sim.afterOpen = swap;
    expect(openProjectFile(at('a.txt'), root)).toMatchObject({ state: 'unreadable', why: 'changed while it was opened, so it is not read' });
  });

  it('a second open and lstat answer alike for an unchanged file', () => {
    const fd = fs.openSync(at('a.txt'), 'r');
    try {
      const st = fs.fstatSync(fd, { bigint: true });
      expect([isStillNamed(at('a.txt'), st, true), isStillNamed(at('a.txt'), st, false)]).toEqual([true, true]);
      const other = { ...st, ino: st.ino + 1n } as fs.BigIntStats;
      expect([isStillNamed(at('a.txt'), other, true), isStillNamed(at('a.txt'), other, false)]).toEqual([false, false]);
    } finally {
      fs.closeSync(fd);
    }
  });
});

describe('inside the project, by Windows paths', () => {
  it.each([
    ['C:\\Work\\proj', 'c:\\work\\PROJ\\.purpose', true],
    ['C:\\Work\\proj', 'C:\\Work\\proj', true],
    ['C:\\Work\\proj', 'C:\\Work\\proj\\..notes\\a', true],
    ['C:\\', 'C:\\a', true],
    ['\\\\host\\share\\proj', '\\\\HOST\\share\\proj\\a', true],
    ['C:\\Work\\proj', 'C:\\Work\\proj-other\\a', false],
    ['C:\\Work\\proj', 'C:\\Work\\a', false],
    ['C:\\Work\\proj', 'D:\\Work\\proj\\a', false],
    ['C:\\Work\\proj', '\\\\host\\share\\a', false],
    ['C:\\Work\\proj', '\\\\.\\pipe\\a', false],
  ])('%s holds %s: %s', (folder, file, inside) => {
    expect(insideFolder(folder, file, path.win32)).toBe(inside);
  });

  it('a root and a file in two spellings are one project, and the file is given under the root as it was spelled', (ctx) => {
    const other = spellingsOf(root)[0]?.dir;
    if (other === undefined) ctx.skip('a folder has one spelling here (letter case counts)');
    expect(openProjectFile(at('a.txt'), other as string)).toMatchObject({ state: 'ok', text: 'mine', real: path.join(other as string, 'a.txt') });
    expect(openProjectFile(path.join(outer, 'secret.txt'), other as string)).toMatchObject({ state: 'outside-root' });
  });
});
