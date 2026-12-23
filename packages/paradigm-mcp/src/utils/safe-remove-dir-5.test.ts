// @keeps the recursive delete enters only what is a real directory at the moment it looks, unlinks a link itself, and stops when a folder is no longer the one it chose
/**
 * Fifth security check, L2: the walk of safeRemoveDir. Every folder is a temp
 * folder made here; the link targets are temp folders too.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { safeRemoveDir } from './safe-write.js';

let tmp: string;
let root: string;
let victim: string;

// The writer imports fs as a namespace, which cannot be spied on. The builtin's own object can be changed and the
// namespace told to follow (syncBuiltinESMExports); `restore` puts the real functions back.
const cfs = createRequire(import.meta.url)('fs') as typeof fs;
const real = { readdirSync: cfs.readdirSync, lstatSync: cfs.lstatSync };
function patch<K extends keyof typeof real>(name: K, wrap: (orig: (typeof real)[K]) => unknown): void {
  (cfs as unknown as Record<string, unknown>)[name] = wrap(real[name]);
  syncBuiltinESMExports();
}
function restore(): void {
  Object.assign(cfs, real);
  syncBuiltinESMExports();
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-rmdir-')));
  root = path.join(tmp, 'root');
  victim = path.join(tmp, 'victim');
  fs.mkdirSync(path.join(root, 'd', 'a', 'b'), { recursive: true });
  fs.mkdirSync(path.join(victim, 'inner'), { recursive: true });
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'keep');
  fs.writeFileSync(path.join(victim, 'inner', 'keep.txt'), 'keep');
  fs.writeFileSync(path.join(root, 'd', 'a', 'b', 'f.txt'), 'x');
});
afterEach(() => {
  restore();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('safeRemoveDir walk', () => {
  it('a link to a folder or a file, at any depth, is unlinked and its target is untouched', () => {
    fs.symlinkSync(victim, path.join(root, 'd', 'to-dir'));
    fs.symlinkSync(victim, path.join(root, 'd', 'a', 'b', 'deep-to-dir'));
    fs.symlinkSync(path.join(victim, 'keep.txt'), path.join(root, 'd', 'a', 'to-file'));
    expect(safeRemoveDir(path.join(root, 'd'), { root })).toBe(true);
    expect(fs.existsSync(path.join(root, 'd'))).toBe(false);
    expect(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(path.join(victim, 'inner', 'keep.txt'), 'utf8')).toBe('keep');
  });

  it('a folder swapped for a link after the listing is not entered: the walk looks again before it descends', () => {
    const a = path.join(root, 'd', 'a');
    let swapped = false;
    // the swap happens right after `d` is listed, before `a` is looked at
    patch('readdirSync', (orig) => ((p: fs.PathLike, o?: never) => {
      const out = (orig as (p: fs.PathLike, o?: never) => unknown)(p, o);
      if (!swapped && String(p) === path.join(root, 'd')) {
        swapped = true;
        fs.rmSync(a, { recursive: true });
        fs.symlinkSync(victim, a);
      }
      return out;
    }));
    expect(safeRemoveDir(path.join(root, 'd'), { root })).toBe(true);
    expect(swapped).toBe(true);
    expect(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(path.join(victim, 'inner', 'keep.txt'), 'utf8')).toBe('keep');
  });

  it('a folder replaced by another folder between being chosen and being listed stops the walk: nothing of the other folder is removed', () => {
    const a = path.join(root, 'd', 'a');
    let n = 0;
    // `a` is looked at twice: when chosen (as a child of d) and again before it is listed. Swap between the two.
    patch('lstatSync', (orig) => ((p: fs.PathLike, o?: never) => {
      const out = (orig as (p: fs.PathLike, o?: never) => unknown)(p, o);
      if (String(p) === a && ++n === 1) {
        fs.renameSync(a, path.join(tmp, 'moved-away'));
        fs.renameSync(victim, a);
      }
      return out;
    }));
    expect(safeRemoveDir(path.join(root, 'd'), { root })).toBe(false);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(fs.readFileSync(path.join(a, 'keep.txt'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(path.join(a, 'inner', 'keep.txt'), 'utf8')).toBe('keep');
  });
});
