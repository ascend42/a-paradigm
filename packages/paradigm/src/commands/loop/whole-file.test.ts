// @covers #loop-cli:checker-corrections
/**
 * A whole-file anchor (0-0) is judged as the whole file (review 22e959d27, finding 4): clean, changed, accepted, and an empty
 * file. flow-health can pass in a project that has one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runLoopBuiltin } from './index.js';
import { driftAcceptCommand } from '../drift.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\n';
const PURPOSE = 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:0-0\n';

let root: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
async function recordBaseline(): Promise<void> {
  const db = await openAspectGraph(root);
  checkDrift(db, root, undefined, false);
  closeAspectGraph(db, root);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'whole-file-'));
  process.exitCode = 0;
  vi.spyOn(process.stdout, 'write').mockImplementation((_c: any) => true);
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: any) => true);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

async function built(text: string): Promise<void> {
  write('.purpose', PURPOSE);
  write('src/a.ts', text);
  await rebuildStaticFiles(root, undefined, { machineHome: false });
  await recordBaseline();
}

describe('a whole-file anchor (0-0) is judged as the whole file (finding 4)', () => {
  it('clean: the file as it was recorded passes', async () => {
    await built(ALPHA);
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

  it('changed: an edit anywhere in the file is modified (exit 1), not unverified', async () => {
    await built(ALPHA);
    write('src/a.ts', ALPHA + 'const more = 3;\n');
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: false, failed: 1 });
  });

  it('accepted: after a reviewed edit, accept takes the whole file and the check passes', async () => {
    await built(ALPHA);
    write('src/a.ts', ALPHA + 'const more = 3;\n');
    await driftAcceptCommand('alpha', { root });
    expect(process.exitCode).toBe(0);
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

  it('an empty file is a whole-file anchor too: clean while empty, modified once it has text', async () => {
    await built('');
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1, failed: 0 });
    write('src/a.ts', 'const x = 1;\n');
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: false, failed: 1 });
  });
});
