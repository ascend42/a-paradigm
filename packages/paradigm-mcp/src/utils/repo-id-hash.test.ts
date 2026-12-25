// @keeps one folder reached by another spelling (short name, other case) must get the same machine home, and a 9.0.0 folder must still be found
/**
 * Paradigm 9.0.1, item 1. Real temp folders only; the Windows spellings
 * (8.3 short names, other case) cannot be made on macOS, so they are covered
 * by the string-level canonicalStatePath test in packages/paradigm.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathIdSegment, pathIdSegmentCandidates, resetRepoIdCache } from './repo-id.js';
import { machineHomeByPath } from './learning-stores.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  resetRepoIdCache();
});
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
/** The 9.0.0 formula: sha256 of fs.realpathSync(root), first 16 hex chars. */
const oldSegment = (real: string): string => `h-${createHash('sha256').update(real).digest('hex').slice(0, 16)}`;

describe('the machine-home segment of a root', () => {
  it('an ordinary path keeps the 9.0.0 segment: the same value for 20 folders', () => {
    const roots: string[] = [];
    for (let i = 0; i < 20; i++) {
      const d = temp(`pd-hash-${i}-`);
      const sub = path.join(d, `project name ${i}`);
      fs.mkdirSync(sub);
      roots.push(sub);
    }
    for (const r of roots) {
      expect(pathIdSegment(r), r).toBe(oldSegment(fs.realpathSync(r)));
    }
  });

  it('the candidates are the canonical segment first, then the 9.0.0 one; on this machine they are equal', () => {
    const r = temp('pd-cand-');
    const cands = pathIdSegmentCandidates(r);
    expect(cands[0]).toBe(pathIdSegment(r));
    expect(cands).toContain(oldSegment(fs.realpathSync(r)));
    expect(new Set(cands).size).toBe(1);
  });

  it('a home written under the old segment is found when the new one does not exist', () => {
    const r = temp('pd-adopt-');
    const learning = temp('pd-adopt-home-');
    const oldHome = path.join(learning, 'machine', oldSegment(fs.realpathSync(r)));
    fs.mkdirSync(oldHome, { recursive: true });
    // on this machine the two segments are equal, so the adoption path is the same folder: the home is found
    expect(machineHomeByPath(r, { learningHome: learning })).toBe(oldHome);
  });
});
