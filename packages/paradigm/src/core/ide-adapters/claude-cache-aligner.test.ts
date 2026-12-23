// @covers #cache-aligner:round-trip seen output
/**
 * Cache-aligner rule (#cache-aligner): the generated CLAUDE.md must be
 * byte-stable across `paradigm sync` runs, so the host's cache over it
 * survives a version bump or a reindex. Until 9.0 volatile values (schema
 * version, symbol count, date, arc) sat in a trailer below a marker. 9.0
 * generates none of them: the whole region is stable, and there is no trailer.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { ClaudeAdapter } from './claude.js';
import { loadParadigmFiles } from './index.js';
import { createMockParadigmFiles, createTempProject } from '../../test-utils.js';
import type { ParadigmFiles } from './types.js';

const adapter = new ClaudeAdapter();

describe('CLAUDE.md cache-aligner (#cache-aligner)', () => {
  it('carries no trailer marker, version, symbol count or date', () => {
    const doc = adapter.generate(createMockParadigmFiles({ projectName: 'cache-proj' }) as ParadigmFiles);
    expect(doc).not.toContain('paradigm:volatile-trailer');
    expect(doc).not.toContain('Symbols indexed');
    expect(doc).not.toContain('symbol schema');
    expect(doc).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
  });

  it('a reindex that changes the symbol count leaves the generated text byte-identical', () => {
    const { rootDir, cleanup } = createTempProject();
    try {
      const before = adapter.generate(loadParadigmFiles(rootDir)!);
      fs.writeFileSync(
        path.join(rootDir, '.paradigm', 'scan-index.json'),
        JSON.stringify({ components: { a: {}, b: {}, c: {} }, flows: { f: {} }, gates: [], signals: [] }),
        'utf8',
      );
      expect(adapter.generate(loadParadigmFiles(rootDir)!)).toBe(before);
    } finally {
      cleanup();
    }
  });
});
