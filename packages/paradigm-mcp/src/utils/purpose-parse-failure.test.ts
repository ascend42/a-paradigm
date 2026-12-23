// @keeps guards that a .purpose that does not parse is named by the readers, not skipped silently (T-2026-12-14-001)
/**
 * T-2026-12-14-001 — the MCP readers report a .purpose that does not parse:
 * checkIntegrity lists it in purposeParseFailures, and the reindex summary
 * counts it as an issue and names it (rebuildStaticFiles logs a warning).
 *
 * Imports @a-company/premise-core via its built dist — rebuild premise-core
 * and purpose-core after changing them.
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { checkIntegrity } from './integrity-checker.js';
import { rebuildStaticFiles, summarizeRebuild } from '../tools/reindex.js';

let root: string;
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function project(): string {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-parse-'));
  fs.mkdirSync(path.join(root, 'ok'));
  fs.mkdirSync(path.join(root, 'bad'));
  fs.writeFileSync(path.join(root, 'ok', '.purpose'), 'components:\n  fine:\n    description: ok\n');
  fs.writeFileSync(path.join(root, 'bad', '.purpose'), 'components:\n  broken:\n    description: runs with discipline: auto set\n');
  return root;
}

describe('MCP readers report .purpose parse failures', () => {
  it('checkIntegrity lists the file', async () => {
    const dir = project();
    const report = checkIntegrity(await aggregateFromDirectory(dir), dir);
    expect(report.purposeParseFailures).toEqual([
      { file: path.join('bad', '.purpose'), message: expect.stringContaining('did not parse') },
    ]);
  });

  it('a healthy project has no parse failures', async () => {
    const dir = project();
    fs.rmSync(path.join(dir, 'bad', '.purpose'));
    expect(checkIntegrity(await aggregateFromDirectory(dir), dir).purposeParseFailures).toEqual([]);
  });

  it('reindex reports the file and counts it as an issue', async () => {
    const dir = project();
    const result = await rebuildStaticFiles(dir);
    expect(result.purposeParseFailures?.map((f) => f.file)).toEqual([path.join('bad', '.purpose')]);
    const summary = summarizeRebuild(result);
    expect(summary.purposeParseFailures).toHaveLength(1);
    expect(summary.issues).toBeGreaterThanOrEqual(1);
  });
});
