// @covers #loop-cli:checker-corrections
/**
 * The offline drift check reads only a file really inside the project (review 22e959d27, finding 3): a link out of the
 * project, a link through a linked folder, a folder and a named pipe are unverified, never read, never a pass; a link whose
 * real path is inside is judged; a project root reached through a link is judged.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { runLoopBuiltin } from './index.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\nconst alphaThree = 3;\n';
const PURPOSE = 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-2\n';

let root: string;
let outer: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
/** Records the baseline of every anchor, as a drift check in the CLI or the MCP does. */
async function recordBaseline(): Promise<void> {
  const db = await openAspectGraph(root);
  checkDrift(db, root, undefined, false);
  closeAspectGraph(db, root);
}

beforeEach(() => {
  outer = fs.mkdtempSync(path.join(os.tmpdir(), 'links-outer-'));
  root = path.join(outer, 'proj');
  fs.mkdirSync(root);
  process.exitCode = 0;
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: any) => true);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(outer, { recursive: true, force: true });
});

/** A project whose src/a.ts is judged against a baseline recorded while it was a regular file. */
async function projectWithBaseline(): Promise<void> {
  write('.purpose', PURPOSE);
  write('src/a.ts', ALPHA);
  await rebuildStaticFiles(root, undefined, { machineHome: false });
  await recordBaseline();
}

describe('the offline drift check does not follow a link out of the project (finding 3)', () => {
  it('a file that is a link to a file outside the project is unverified, not read', async () => {
    await projectWithBaseline();
    fs.writeFileSync(path.join(outer, 'secret.ts'), ALPHA);
    fs.rmSync(path.join(root, 'src', 'a.ts'));
    fs.symlinkSync(path.join(outer, 'secret.ts'), path.join(root, 'src', 'a.ts'));
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('outside the project');
  });

  it('a folder that is a link to a folder outside the project is unverified', async () => {
    write('.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/ext/a.ts:1-2\n');
    write('src/ext/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    await recordBaseline();
    fs.mkdirSync(path.join(outer, 'ext'));
    fs.writeFileSync(path.join(outer, 'ext', 'a.ts'), ALPHA);
    fs.rmSync(path.join(root, 'src', 'ext'), { recursive: true, force: true });
    fs.symlinkSync(path.join(outer, 'ext'), path.join(root, 'src', 'ext'));
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('outside the project');
  });

  it('a link whose real path is inside the project is judged', async () => {
    write('real/a.ts', ALPHA);
    write('.purpose', PURPOSE);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.symlinkSync(path.join(root, 'real', 'a.ts'), path.join(root, 'src', 'a.ts'));
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    await recordBaseline();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

});

describe('the same project directly and through a link gives the same answer (item 2)', () => {
  it('flow-check, purpose-validate, drift and the flow-health builtins agree for the project and its link', async () => {
    const real = path.join(outer, 'real');
    fs.mkdirSync(real);
    root = real;
    write('.purpose', `${PURPOSE}flows:\n  checkout-flow:\n    description: f\n    steps:\n      - action: check\n        symbol: ^cart-valid\n`);
    write('portal.yaml', "version: '1.0'\ngates:\n  ^cart-valid:\n    description: the cart is valid\n");
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(real, undefined, { machineHome: false });
    await recordBaseline();
    const via = path.join(outer, 'via');
    fs.symlinkSync(real, via);
    const cases: Array<[string, Record<string, unknown>]> = [
      ['paradigm.flow-check', { flowId: '$checkout-flow', checkImplementation: true }],
      ['paradigm.flow-check', {}],
      ['paradigm.purpose-validate', {}],
      ['paradigm.drift', {}],
    ];
    for (const [name, args] of cases) {
      const direct = await runLoopBuiltin(name, real, args);
      const linked = await runLoopBuiltin(name, via, args);
      const pick = (r: { ok: boolean; passed: number; failed: number; error?: string }) => ({ ok: r.ok, passed: r.passed, failed: r.failed, error: r.error });
      expect(pick(linked), name).toEqual(pick(direct));
      expect(direct.error, name).toBeUndefined();
      expect(direct.ok, name).toBe(true);
    }
  });
});

describe('the offline drift check does not open a folder or a named pipe (finding 3)', () => {
  it('a folder at the anchor path is unverified, never read', async () => {
    await projectWithBaseline();
    fs.rmSync(path.join(root, 'src', 'a.ts'));
    fs.mkdirSync(path.join(root, 'src', 'a.ts'));
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('cannot be read');
  });

  it('a named pipe at the anchor path is unverified and does not hang the check', async () => {
    await projectWithBaseline();
    fs.rmSync(path.join(root, 'src', 'a.ts'));
    const made = spawnSync('mkfifo', [path.join(root, 'src', 'a.ts')]);
    expect(made.status).toBe(0);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('cannot be read');
  });
});
