/**
 * Seed loader (T-sentinel-seed-path): the built-in patterns are imported, not
 * read from beside the module at runtime, so they load from any bundle. Several
 * seeds match on error text only and carry no symbol criteria; the store and
 * matcher must accept them.
 */

import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadAllSeedPatterns, loadUniversalPatterns, loadParadigmPatterns } from './loader.js';
import { SentinelStorage } from '../storage.js';
import { PatternMatcher } from '../matcher.js';

let dir: string | undefined;
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('seed loader', () => {
  it('loads both seed sets without touching the filesystem layout', () => {
    const all = loadAllSeedPatterns();
    expect(all.patterns.length).toBe(
      loadUniversalPatterns().patterns.length + loadParadigmPatterns().patterns.length,
    );
    expect(all.patterns.length).toBeGreaterThan(1);
  });

  it('returns a fresh copy each call', () => {
    const a = loadUniversalPatterns();
    a.patterns.length = 0;
    expect(loadUniversalPatterns().patterns.length).toBeGreaterThan(0);
  });

  it('seeds import into a store and match an incident, including symbol-less patterns', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-seeds-'));
    const store = new SentinelStorage(path.join(dir, 'sentinel.db'));
    await store.ensureReady();
    const seeds = loadAllSeedPatterns();
    expect(seeds.patterns.some((p) => !p.pattern.symbols)).toBe(true);

    const result = store.importPatterns(seeds, { overwrite: false });
    expect(result.imported).toBe(seeds.patterns.length);
    for (const p of store.getAllPatterns()) expect(p.pattern.symbols).toBeTypeOf('object');

    const id = store.recordIncident({
      error: { message: "TypeError: Cannot read properties of null (reading 'x')", type: 'TypeError' },
      symbols: { component: '#checkout' },
      environment: 'production',
    } as never);
    const incident = store.getIncident(id)!;
    expect(() => new PatternMatcher(store).match(incident)).not.toThrow();
    store.close();
  });
});
