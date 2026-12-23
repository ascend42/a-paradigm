// @keeps a raw fs.writeFileSync or fs.appendFileSync does not appear in the two packages outside the allowlist: a new writer goes through the link-refusing writer
/**
 * The lint that keeps the class from growing back (9.0 review N2): every raw
 * write call in packages/paradigm-mcp/src and packages/paradigm/src is listed,
 * by file and count, in raw-write-allowlist.json with why it is not the
 * link-refusing writer (#safe-write). A new file with one, or one more in a
 * listed file, fails here.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import allowlist from './raw-write-allowlist.json' with { type: 'json' };

const PACKAGES = path.resolve(__dirname, '..', '..', '..');
const RAW = /\b(?:fs\.)?(?:writeFileSync|appendFileSync)\(/g;

function count(file: string): number {
  let n = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*')) continue;
    n += (line.match(RAW) ?? []).length;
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

describe('raw file writes', () => {
  it('no file outside the allowlist has a raw write, and no listed file has more than its count', () => {
    const files = (allowlist as { files: Record<string, { count: number; why: string }> }).files;
    const over: string[] = [];
    for (const base of ['paradigm-mcp/src', 'paradigm/src']) {
      for (const abs of sources(path.join(PACKAGES, ...base.split('/')))) {
        const rel = path.relative(PACKAGES, abs).split(path.sep).join('/');
        const n = count(abs);
        const allowed = files[rel]?.count ?? 0;
        if (n > allowed) over.push(`${rel}: ${n} raw write call(s), ${allowed} allowed. Use atomicWrite / safeAppend / writeStateFile / appendStateFile from utils/safe-write.ts, or say why not in raw-write-allowlist.json`);
      }
    }
    expect(over).toEqual([]);
  });

  it('every allowlist row says why, and names a file that exists', () => {
    for (const [rel, row] of Object.entries((allowlist as { files: Record<string, { count: number; why: string }> }).files)) {
      expect(row.why.length, rel).toBeGreaterThan(10);
      expect(fs.existsSync(path.join(PACKAGES, ...rel.split('/'))), rel).toBe(true);
    }
  });
});
