// @covers #loop-cli:checker-corrections
/**
 * A reindex the checker runs (paradigm.reindex) exits 2 when one of its steps failed, and says which one (N4). Each step's
 * loader is stubbed to fail in turn; the rest of the reindex is the real one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runLoopBuiltin } from './index.js';

const broken = vi.hoisted(() => ({ step: '' }));
const boom = (): never => {
  throw new Error('boom');
};

vi.mock('../../../../paradigm-mcp/src/utils/personas-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildPersonaIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildPersonaIndex: (...a: unknown[]) => (broken.step === 'personas' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/protocol-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildProtocolIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildProtocolIndex: (...a: unknown[]) => (broken.step === 'protocols' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/syllabus-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildSyllabusIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildSyllabusIndex: (...a: unknown[]) => (broken.step === 'syllabus' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/scenario-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildScenarioIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildScenarioIndex: (...a: unknown[]) => (broken.step === 'scenarios' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/university-loader.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildUniversityIndex as (...a: unknown[]) => unknown;
  return { ...m, rebuildUniversityIndex: (...a: unknown[]) => (broken.step === 'university' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/import-edges-store.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildImportEdges as (...a: unknown[]) => unknown;
  return { ...m, rebuildImportEdges: (...a: unknown[]) => (broken.step === 'import-edges' ? boom() : real(...a)) };
});
vi.mock('../../../../paradigm-mcp/src/utils/work-map-store.js', async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const real = m.rebuildWorkMap as (...a: unknown[]) => unknown;
  return { ...m, rebuildWorkMap: (...a: unknown[]) => (broken.step === 'work-map' ? boom() : real(...a)) };
});

const STEPS = ['import-edges', 'work-map', 'personas', 'protocols', 'syllabus', 'scenarios', 'university'];

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reindex-steps-'));
  fs.writeFileSync(path.join(root, '.purpose'), 'name: demo\naspects:\n  ~alpha:\n    description: a\n    anchors:\n      - src/a.ts:1-2\n');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const a = 1;\nconst b = 2;\n');
  // the university index is only rebuilt where a university folder exists
  fs.mkdirSync(path.join(root, '.paradigm', 'university'), { recursive: true });
});
afterEach(() => {
  broken.step = '';
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a reindex the checker runs exits 2 when one of its steps failed (N4)', () => {
  it('a project with no step failing is reindexed without an error', async () => {
    const r = await runLoopBuiltin('paradigm.reindex', root);
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
  });

  it.each(STEPS)('the %s step failing makes the reindex exit 2 and names the step', async (step) => {
    broken.step = step;
    const r = await runLoopBuiltin('paradigm.reindex', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain(`${step}: boom`);
  });
});
