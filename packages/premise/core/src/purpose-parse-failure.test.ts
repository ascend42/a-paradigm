/**
 * T-2026-12-14-001 — a .purpose that does not parse is an aggregation error,
 * never a silent skip: integrity counts built on the aggregation would
 * otherwise drift (undeclared references jumped 57 → 75 with no error).
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory, findPurposeParseFailures } from './aggregator.js';
import { getLiveIndex, invalidateLiveIndex } from './live-index.js';

let root: string;
afterEach(() => {
  invalidateLiveIndex(root);
  fs.rmSync(root, { recursive: true, force: true });
});

function project(): string {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-parse-'));
  fs.mkdirSync(path.join(root, 'ok'));
  fs.mkdirSync(path.join(root, 'bad'));
  fs.writeFileSync(path.join(root, 'ok', '.purpose'), 'components:\n  fine:\n    description: ok\n');
  fs.writeFileSync(path.join(root, 'bad', '.purpose'), 'components:\n  broken:\n    description: y\n    signals:\n      - !order-placed\n');
  return root;
}

describe('aggregation reports .purpose parse failures', () => {
  it('aggregateFromDirectory records the file as a parse error', async () => {
    const result = await aggregateFromDirectory(project());
    const failures = findPurposeParseFailures(result);
    expect(failures).toHaveLength(1);
    expect(failures[0].file).toBe(path.join(root, 'bad', '.purpose'));
    expect(failures[0].message).toContain('Unquoted symbol list item');
    expect(result.symbols.some((s) => s.symbol === '#fine')).toBe(true);
    expect(result.symbols.some((s) => s.symbol === '#broken')).toBe(false);
  });

  it('the cached live index reports it too', async () => {
    await getLiveIndex(project());
    const { result } = await getLiveIndex(root);
    expect(findPurposeParseFailures(result)).toHaveLength(1);
  });
});
