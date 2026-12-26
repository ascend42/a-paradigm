// @covers #project-file:refuses-outside-and-non-files
/**
 * A small project is validated, indexed and checked for drift, with its root in every spelling this system takes for it.
 * paradigm-plugin-windows.yml runs this on Windows: each file there goes through #project-file, so a rule that does not hold
 * on Windows would refuse every one. A failure prints what the system says about the files.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { collectRefusals } from '@a-company/purpose-core';
import { describeFile, spellingsOf } from '../../purpose/core/src/test-file-ids.js';
import { purposeValidateCommand } from '../src/commands/purpose/validate.js';
import { rebuildStaticFiles } from '../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../paradigm-mcp/src/utils/aspect-graph.js';

const PURPOSE = 'name: small\ncomponents:\n  widget:\n    description: a component\naspects:\n  ~rule:\n    description: a rule\n    anchors:\n      - src/a.ts:1-2\n';

let given: string;

beforeAll(() => {
  // not resolved: on a GitHub Windows runner the temp folder has a short name (RUNNER~1)
  given = fs.mkdtempSync(path.join(os.tmpdir(), 'small-project-'));
  for (const [rel, text] of [
    ['.purpose', PURPOSE],
    ['src/.purpose', 'name: src\ncomponents:\n  part:\n    description: another component\n'],
    ['src/a.ts', 'export const a = 1;\nexport const b = 2;\n'],
    ['portal.yaml', 'version: "1.0.0"\ngates:\n  member:\n    description: a member\n    prizes: []\n'],
    ['.paradigm/config.yaml', 'version: "2.0"\nproject: small\n'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(given, rel)), { recursive: true });
    fs.writeFileSync(path.join(given, rel), text);
  }
});
afterAll(() => fs.rmSync(given, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const roots = () => [{ how: 'as the system gives it', dir: given }, ...spellingsOf(given)];
const about = (how: string, dir: string, more: unknown): string => `root ${how}\n${describeFile(path.join(dir, '.purpose'), dir)}\n${JSON.stringify(more, null, 1)}`;

describe('a small project on this system', () => {
  it('purpose validate passes, and refuses no file', async () => {
    for (const { how, dir } of roots()) {
      const out: string[] = [];
      const keep = (...a: unknown[]) => { out.push(a.map(String).join(' ')); return true; };
      vi.spyOn(console, 'log').mockImplementation(keep);
      vi.spyOn(console, 'error').mockImplementation(keep);
      vi.spyOn(process.stderr, 'write').mockImplementation(keep as never);
      const exit = vi.spyOn(process, 'exit').mockImplementation(((code: number) => { throw new Error(`exit ${code}`); }) as never);
      const { refusals } = await collectRefusals(async () => { await purposeValidateCommand(dir).catch((e: unknown) => out.push(String(e))); });
      const exits = exit.mock.calls.length;
      vi.restoreAllMocks();
      const why = about(how, dir, { refusals, out });
      expect({ exits, refusals }, why).toEqual({ exits: 0, refusals: [] });
      expect(out.join('\n'), why).toContain('All purpose files are valid');
    }
  });

  it('the index is built with every symbol, and the drift check that follows is clean', async () => {
    for (const { how, dir } of roots()) {
      const { value, refusals } = await collectRefusals(async () => {
        const built = await rebuildStaticFiles(dir, undefined, { machineHome: false });
        const db = await openAspectGraph(dir);
        const drift = checkDrift(db, dir, undefined, false).map((r) => ({ path: r.path, status: r.status }));
        closeAspectGraph(db, dir);
        return { built, drift };
      });
      const { built, drift } = value;
      const why = about(how, dir, { refusals, failedSteps: built.failedSteps, breakdown: built.breakdown, drift, anchor: describeFile(path.join(dir, 'src', 'a.ts'), dir) });
      expect({ refusals, failed: built.failedSteps ?? [] }, why).toEqual({ refusals: [], failed: [] });
      expect(built.breakdown, why).toMatchObject({ component: 2, aspect: 1, gate: 1 });
      expect(drift, why).toEqual([{ path: 'src/a.ts', status: 'clean' }]);
    }
  });
});
