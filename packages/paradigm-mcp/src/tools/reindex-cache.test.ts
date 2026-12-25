/**
 * #reindex: a reindex clears the SessionStart status cache, and a map a normal
 * reindex wrote is read back as it is (not rebuilt in memory) when no file was deleted.
 */
// @keeps the reindex clears the SessionStart status cache (clearMigrateStatusCache), and a map a normal reindex wrote is read back as saved, not rebuilt
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearMigrateStatusCache } from './reindex.js';
import { loadWorkMap, rebuildWorkMap, workMapPath } from '../utils/work-map-store.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reindex-cache-'));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const aggregation = { symbols: [], purposeFiles: [] };

describe('clearMigrateStatusCache', () => {
  it('removes the status cache file', () => {
    const cache = path.join(root, '.paradigm', '.migrate-status');
    fs.writeFileSync(cache, '9.0.2 3 9.0.1 /x/package.json\n');
    clearMigrateStatusCache(root);
    expect(fs.existsSync(cache)).toBe(false);
  });

  it('is a no-op when the cache is absent', () => {
    expect(() => clearMigrateStatusCache(root)).not.toThrow();
  });

  it('leaves a symbolic link and its target alone (nothing is removed through a link)', () => {
    const target = path.join(root, 'elsewhere.txt');
    fs.writeFileSync(target, 'keep');
    const cache = path.join(root, '.paradigm', '.migrate-status');
    fs.symlinkSync(target, cache);
    clearMigrateStatusCache(root);
    expect(fs.lstatSync(cache).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).toBe('keep');
  });
});

describe('a persisted work map', () => {
  it('is read back as it is, not treated as stale, when no file was deleted', () => {
    const src = { rootDir: root, aggregation };
    const built = rebuildWorkMap(src);
    expect(fs.existsSync(workMapPath(root))).toBe(true);
    const loaded = loadWorkMap(src, { build: false });
    expect(loaded).not.toBeNull();
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(built));
  }, 60000);
});
