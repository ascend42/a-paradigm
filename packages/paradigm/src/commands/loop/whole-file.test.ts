// @covers #loop-cli:checker-corrections
/**
 * A whole-file anchor (0-0) is judged as the whole file (review 22e959d27, finding 4): clean, changed, accepted, and an empty
 * file. flow-health can pass in a project that has one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as crypto from 'crypto';
import * as path from 'path';
import { runLoopBuiltin } from './index.js';
import { driftAcceptCommand, driftCheckCommand } from '../drift.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift, acceptAspectBaselines } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';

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

/**
 * 9.0.2 hashed the lines 0 to 0 of a whole-file anchor: the hash of no text, in both columns, whatever the file held. The row
 * is made here as `paradigm reindex` and `paradigm drift check` of 9.0.2 leave it.
 */
describe('a whole-file anchor recorded by 9.0.2 has no baseline', () => {
  const EMPTY = crypto.createHash('sha256').update('').digest('hex');
  async function recordedBy902(text: string): Promise<void> {
    await built(text);
    const db = await openAspectGraph(root);
    db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, original_content = NULL, drifted = 0', [EMPTY, EMPTY]);
    closeAspectGraph(db, root);
  }
  const live = async () => {
    const db = await openAspectGraph(root);
    const results = checkDrift(db, root, undefined, false);
    closeAspectGraph(db, root);
    return results.map((r) => r.status);
  };
  const cli = async () => {
    let out = '';
    vi.spyOn(process, 'cwd').mockImplementation(() => root);
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out += a.join(' '); });
    await driftCheckCommand({ json: true });
    return (JSON.parse(out) as { details: Array<{ status: string }> }).details.map((d) => d.status);
  };

  it('the checker says no baseline is recorded and what to do; a reindex records the file, and it is judged from then on', async () => {
    await recordedBy902(ALPHA);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, failed: 0 });
    expect(r.error).toContain('src/a.ts:0-0 has no recorded baseline');
    expect(r.error).toContain('Run paradigm reindex in a terminal');
    // a loop's own reindex records none, and does not hide that
    await runLoopBuiltin('paradigm.reindex', root);
    expect((await runLoopBuiltin('paradigm.drift', root)).error).toContain('has no recorded baseline');

    const rebuilt = await rebuildStaticFiles(root, undefined, { machineHome: false });
    expect(rebuilt.aspectGraphStats?.baselinesRecorded).toMatchObject({ count: 1 });
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1 });
    write('src/a.ts', ALPHA + 'const more = 3;\n');
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: false, failed: 1 });
  });

  it.each([['live', live], ['CLI', cli]])('the %s check is clean on a file nobody touched, as in 9.0.2, and records it', async (_name, check) => {
    await recordedBy902(ALPHA);
    expect(await check()).toEqual(['clean']);
    write('src/a.ts', ALPHA + 'const more = 3;\n');
    expect(await check()).toEqual(['modified']);
  });

  it.each([['live', live], ['CLI', cli]])('a file of blank lines nobody touched is clean in the %s check, not a cosmetic change', async (_name, check) => {
    await recordedBy902('\n\n');
    expect(await check()).toEqual(['clean']);
  });

  it.each([['live', live], ['CLI', cli]])('a file that really is empty is clean in the %s check and in the checker', async (_name, check) => {
    await recordedBy902('');
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1 });
    expect(await check()).toEqual(['clean']);
    // that check recorded it as an empty file, so text in it is a change
    write('src/a.ts', 'const x = 1;\n');
    expect(await check()).toEqual(['modified']);
  });

  it.each([['live', live], ['CLI', cli]])('an empty file recorded now is modified in the %s check once it has text', async (_name, check) => {
    write('.purpose', PURPOSE);
    write('src/a.ts', '');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    expect(await check()).toEqual(['clean']);
    write('src/a.ts', 'const x = 1;\n');
    expect(await check()).toEqual(['modified']);
  });

  it('a file emptied after it held only blank lines stays told apart', async () => {
    await built('\n\n');
    write('src/a.ts', '');
    expect(await live()).toEqual(['cosmetic']);
    write('src/a.ts', 'const x = 1;\n');
    expect(await cli()).toEqual(['modified']);
  });

  it('accept records the file and gives no old hash', async () => {
    await recordedBy902(ALPHA);
    const db = await openAspectGraph(root);
    const r = acceptAspectBaselines(db, root, '~alpha', new Map([['~alpha', path.join(root, '.purpose')]]));
    closeAspectGraph(db, root);
    expect(r).toMatchObject({ ok: true, anchors: [{ oldHash: null }] });
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1 });
  });
});
