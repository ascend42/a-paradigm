/**
 * Test helper: what the system says about a project file, so that one failed run on another system explains itself. Each id
 * as lstat, the open file and a second open give it, as numbers too, and each path as both realpath functions spell it.
 */
import * as fs from 'fs';

export function describeFile(file: string, root: string): string {
  const ask = (name: string, fn: () => unknown): string => {
    try {
      return `  ${name}: ${String(fn())}`;
    } catch (err) {
      return `  ${name}: ${(err as NodeJS.ErrnoException).code ?? String(err)}`;
    }
  };
  const id = (st: fs.BigIntStats | fs.Stats): string => `dev ${st.dev} ino ${st.ino} mode ${st.mode.toString(8)}`;
  const opened = (bigint: boolean): string => {
    const fd = fs.openSync(file, 'r');
    try {
      return id(bigint ? fs.fstatSync(fd, { bigint: true }) : fs.fstatSync(fd));
    } finally {
      fs.closeSync(fd);
    }
  };
  return [
    `${process.platform}, node ${process.version}, libuv ${process.versions.uv}`,
    `  file: ${file}`,
    `  root: ${root}`,
    ask('realpath of the file', () => fs.realpathSync(file)),
    ask('realpath of the root', () => fs.realpathSync(root)),
    ask('native realpath of the file', () => fs.realpathSync.native(file)),
    ask('native realpath of the root', () => fs.realpathSync.native(root)),
    ask('lstat', () => id(fs.lstatSync(file, { bigint: true }))),
    ask('open file', () => opened(true)),
    ask('second open', () => opened(true)),
    ask('lstat, numbers', () => id(fs.lstatSync(file))),
    ask('open file, numbers', () => opened(false)),
  ].join('\n');
}

/** The other spellings of a folder that name the same one here: letter case, and the 8.3 short or the full name (Windows). */
export function spellingsOf(dir: string): Array<{ how: string; dir: string }> {
  const same = (other: string): boolean => {
    try {
      return other !== dir && fs.realpathSync.native(other) === fs.realpathSync.native(dir);
    } catch {
      return false;
    }
  };
  const swapped = dir.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  return [
    { how: 'the other letter case', dir: swapped },
    { how: 'the full name', dir: fs.realpathSync.native(dir) },
  ].filter((s) => same(s.dir));
}
