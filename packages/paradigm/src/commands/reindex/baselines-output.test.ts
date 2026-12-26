// @covers #IndexCommand:entry behind cli:reindex
/**
 * `paradigm reindex` says which baselines it recorded (the count and the aspects, at most ten names and then "and N more"),
 * and a failed step shows in its summary and in the MCP summary (R4). Only the output is asserted; the rebuild is the real one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { reindexCommand } from './index.js';
import { summarizeRebuild, type RebuildResult } from '../../../../paradigm-mcp/src/tools/reindex.js';

const broken = vi.hoisted(() => ({ step: '' }));
const boom = (): never => {
  throw new Error('boom');
};
vi.mock('../../../../paradigm-mcp/src/utils/personas-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildPersonaIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildPersonaIndex: (...a: unknown[]) => (broken.step === 'personas' ? boom() : real(...a)) };
});

let root: string;
let out: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

/** A project with `count` aspects, each anchored to lines 1-2 of its own file. */
function project(count: number): void {
  let purpose = 'name: demo\ndescription: baseline output fixture\naspects:\n';
  for (let i = 1; i <= count; i++) {
    const name = `aspect-${String(i).padStart(2, '0')}`;
    purpose += `  ~${name}:\n    description: ${name}\n    anchors:\n      - src/${name}.ts:1-2\n`;
    write(`src/${name}.ts`, `const a${i} = 1;\nconst b${i} = 2;\nconst c${i} = 3;\n`);
  }
  write('.purpose', purpose);
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reindex-baselines-'));
  out = '';
  broken.step = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => { out += String(c); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: unknown) => true);
  process.exitCode = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('the plain reindex prints the baselines it recorded (R4)', () => {
  it('names the count and each aspect of a small project', async () => {
    project(2);
    expect(await reindexCommand(root, {})).toBe(true);
    expect(out).toContain('2 baselines recorded for ~aspect-01, ~aspect-02');
  });

  it('names at most ten aspects, then says how many more', async () => {
    project(12);
    expect(await reindexCommand(root, {})).toBe(true);
    expect(out).toContain('12 baselines recorded for ~aspect-01, ~aspect-02');
    expect(out).toContain('~aspect-10 and 2 more');
    expect(out).not.toContain('~aspect-11');
  });
});

describe('a failed reindex step shows in the summaries (R4)', () => {
  it('the MCP summary carries the failed step and its error', () => {
    const result = { symbolCount: 0, breakdown: {}, flowCount: 0, filesWritten: [], failedSteps: [{ step: 'personas', error: 'boom' }] } as unknown as RebuildResult;
    expect(summarizeRebuild(result)).toMatchObject({ failedSteps: [{ step: 'personas', error: 'boom' }] });
  });

  it('the plain reindex prints the failed step and its error', async () => {
    project(1);
    broken.step = 'personas';
    await reindexCommand(root, {});
    expect(out).toContain('personas');
    expect(out).toContain('boom');
  });
});
