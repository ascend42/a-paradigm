// @keeps a raw write, append, mkdir, rename, copy or delete is in the two packages only in a file the allowlist names: a home target, a person's file-writing command or a test helper
/**
 * The lint that keeps the raw-write class closed (9.0 reviews N2 and the third
 * look): every raw call that writes, appends, makes a folder, renames, copies
 * or deletes in packages/paradigm-mcp/src and packages/paradigm/src is counted
 * per file. A file may hold one only when raw-write-allowlist.json lists it,
 * with its count, one of three classes and a reason read from that file's
 * own write sites:
 *
 *   home            the target is outside any path a repository controls
 *                   (the user home, the machine home, a system temp folder);
 *                   the row says which
 *   person-command  a command a person runs whose plain purpose is to write
 *                   those files; the row names the command
 *   test-helper     a helper only tests import
 *
 * Everything else goes through utils/safe-write.ts, which is the one file
 * exempt by name (it is the writer). A new file with a raw call, or one more
 * in a listed file, fails here.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import allowlist from './raw-write-allowlist.json' with { type: 'json' };

const PACKAGES = path.resolve(__dirname, '..', '..', '..');
const SYNC = /(?<![\w$])(?:writeFileSync|appendFileSync|mkdirSync|renameSync|rmSync|rmdirSync|unlinkSync|copyFileSync|cpSync|createWriteStream|symlinkSync|linkSync|truncateSync)\(/g;
/** The promise and callback forms, by the names the two packages import fs under. */
const ASYNC = /(?<![\w$.])(?:fs|fsp|fsPromises|promises)\.(?:promises\.)?(?:writeFile|appendFile|mkdir|rename|rm|rmdir|unlink|copyFile|cp|symlink|truncate)\(/g;
const OPEN = /(?<![\w$])openSync\(/g;
/** An open that only reads: the literal 'r' flag, or O_RDONLY with no write flag on the line. */
const READ_OPEN = /openSync\([^)]*,\s*'r'\s*[,)]|O_RDONLY(?![^\n]*O_(?:WRONLY|RDWR|APPEND|CREAT|TRUNC))/;
const EXEMPT = new Set(['paradigm-mcp/src/utils/safe-write.ts']);
const CLASSES = new Set(['home', 'person-command', 'test-helper']);

export function countRaw(text: string): number {
  let n = 0;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    n += (line.match(SYNC) ?? []).length + (line.match(ASYNC) ?? []).length;
    if (OPEN.test(line) && !READ_OPEN.test(line)) n += (line.match(OPEN) ?? []).length;
    OPEN.lastIndex = 0;
  }
  return n;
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

type Row = { count: number; class: string; why: string };
const rows = (allowlist as unknown as { files: Record<string, Row> }).files;

describe('raw file writes', () => {
  it('the counter sees every call name, and skips comments and read-only opens', () => {
    expect(countRaw("fs.writeFileSync(a, b); fs.appendFileSync(a, b);\nfs.mkdirSync(d);\nfs.renameSync(a, b); fs.rmSync(a); fs.unlinkSync(a); fs.rmdirSync(a);\nfs.copyFileSync(a, b); fs.cpSync(a, b); fs.createWriteStream(a);")).toBe(10);
    expect(countRaw("await fs.writeFile(a, b);\nawait fs.promises.mkdir(d);\nawait fsp.rm(d);\nawait fs.rename(a, b); await fs.unlink(a); await fs.copyFile(a, b); await fs.appendFile(a, b);")).toBe(7);
    expect(countRaw("const fd = fs.openSync(p, 'w');\nfs.openSync(p, O_WRONLY | O_CREAT);\nfs.closeSync(fs.openSync(p, 'wx'));")).toBe(3);
    expect(countRaw("fd = fs.openSync(p, 'r');\nfd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);\n// fs.writeFileSync(a, b)\n * fs.rmSync(a)")).toBe(0);
    expect(countRaw('writeStateFile(a, b); safeMkdirAt(d); safeRename(a, b); safeRemoveDir(d); safeCopyFile(a, b); removeStateFile(a);')).toBe(0);
  });

  it('no file outside the allowlist has a raw write, and no listed file has more than its count', () => {
    const over: string[] = [];
    for (const base of ['paradigm-mcp/src', 'paradigm/src']) {
      for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
        const rel = path.relative(PACKAGES, abs).split(path.sep).join('/');
        if (EXEMPT.has(rel)) continue;
        const n = countRaw(fs.readFileSync(abs, 'utf8'));
        const allowed = rows[rel]?.count ?? 0;
        if (n > allowed) over.push(`${rel}: ${n} raw call(s), ${allowed} allowed. Use writeStateFile / appendStateFile / removeStateFile / safeMkdirAt / safeRename / safeRemoveDir / safeCopyFile from utils/safe-write.ts`);
      }
    }
    expect(over).toEqual([]);
  });

  it('every allowlist row names a file that exists, holds exactly its count, has one of the three classes and says why', () => {
    for (const [rel, row] of Object.entries(rows)) {
      expect(CLASSES.has(row.class), `${rel}: class ${row.class}`).toBe(true);
      expect(row.why.length, rel).toBeGreaterThan(30);
      const abs = path.join(PACKAGES, ...rel.split('/'));
      expect(fs.existsSync(abs), rel).toBe(true);
      // a stale row (a file since converted) is removed, not left
      expect(countRaw(fs.readFileSync(abs, 'utf8')), `${rel}: the row's count`).toBe(row.count);
      if (row.class === 'home') expect(row.why, rel).toMatch(/user home|machine home|system temp|brain home/);
      if (row.class === 'person-command') expect(row.why, rel).toMatch(/`paradigm [a-z]/);
      if (row.class === 'test-helper') expect(rel.includes('test-') || rel.includes('leak-probe') || rel.includes('fixture'), rel).toBe(true);
    }
  });
});
