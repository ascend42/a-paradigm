// @covers #AspectGraph:drift-offline-checker
/**
 * Lines moved by drift are a baseline that belongs with its commit (review 22e959d27, findings 1 and 2): after a heal or an
 * accept, a later shift of the same anchor is `shifted` and heals again, not `modified`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { driftAcceptCommand, driftCheckCommand } from './drift.js';
import { rebuildStaticFiles } from '../../../paradigm-mcp/src/tools/reindex.js';

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\nconst alphaThree = 3;\n';
const PURPOSE_10 = 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:10-12\n';
const PURPOSE_1 = 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-2\n';

let root: string;
let captured: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const git = (args: string[]) =>
  spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });
const commit = (msg: string) => {
  git(['add', '-A']);
  const r = git(['commit', '-q', '-m', msg]);
  expect(r.status).toBe(0);
};
/** A drift check as the CLI runs it (json), with the autoheal the CLI default uses. Returns the first anchor's detail. */
async function check(): Promise<{ status: string; startLine: number; endLine: number; autoHealed?: boolean }> {
  captured = '';
  await driftCheckCommand({ json: true, autoHeal: true });
  const details = JSON.parse(captured.slice(captured.indexOf('{'))).details as Array<{ status: string; startLine: number; endLine: number; autoHealed?: boolean }>;
  expect(details).toHaveLength(1);
  return details[0];
}
const lines = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `// ${tag} ${i + 1}`).join('\n') + '\n';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-shift-'));
  captured = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c: any) => { captured += String(c); return true; });
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { captured += a.join(' ') + '\n'; });
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  process.exitCode = 0;
  git(['init', '-q']);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a healed anchor that moves again is shifted, not modified (finding 1)', () => {
  it('heal, reindex, shift again: the second shift is healed to its new place', async () => {
    write('.purpose', PURPOSE_10);
    write('src/a.ts', lines(9, 'filler') + ALPHA);
    commit('base');
    await rebuildStaticFiles(root, undefined, { machineHome: false });

    write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA);
    commit('shift one');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 15, endLine: 17, autoHealed: true });

    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', lines(3, 'more') + lines(5, 'above') + lines(9, 'filler') + ALPHA);
    commit('shift two');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 18, endLine: 20, autoHealed: true });
  });
});

describe('an accepted baseline that moves is shifted, not modified (finding 2)', () => {
  it('accept, commit, reindex, shift: the moved anchor is shifted and heals', async () => {
    write('.purpose', PURPOSE_1);
    write('src/a.ts', ALPHA);
    commit('base');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', ALPHA.replace('alpha = 1', 'alpha = 9'));
    commit('edit');
    await driftAcceptCommand('alpha', { root });
    commit('accept');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', 'const top = 0;\nconst top2 = 0;\n' + ALPHA.replace('alpha = 1', 'alpha = 9'));
    commit('shift after accept');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 3, endLine: 4, autoHealed: true });
  });
});

/** The commit a baseline is stored with, from the database (null when none). */
async function storedCommit(): Promise<string | null> {
  const { openAspectGraph, closeAspectGraph } = await import('../../../paradigm-mcp/src/utils/aspect-graph.js');
  const db = await openAspectGraph(root);
  const rows = db.exec('SELECT materialized_at_commit FROM anchors WHERE aspect_id = ?', ['~alpha'])[0]?.values ?? [];
  closeAspectGraph(db, root);
  return (rows[0]?.[0] as string | null) ?? null;
}
const head = (): string => git(['rev-parse', 'HEAD']).stdout.trim();

describe('the commit moves with the lines: a dirty tree, an out-of-step commit and an ambiguous text (findings 1, 2)', () => {
  it('a heal with an uncommitted shift stores no commit, and the next shift after a commit is still healed', async () => {
    write('.purpose', PURPOSE_10);
    write('src/a.ts', lines(9, 'filler') + ALPHA);
    commit('base');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA);
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 15, endLine: 17, autoHealed: true });
    expect(await storedCommit()).toBeNull();
    commit('shift one');
    expect(await check()).toMatchObject({ status: 'clean' });
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', lines(3, 'more') + lines(5, 'above') + lines(9, 'filler') + ALPHA);
    commit('shift two');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 18, endLine: 20, autoHealed: true });
  });

  it('an old index whose commit is out of step with its lines still finds the text: shifted, not modified', async () => {
    write('.purpose', PURPOSE_10);
    write('src/a.ts', lines(9, 'filler') + ALPHA);
    commit('base');
    const base = head();
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA);
    commit('shift one');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 15, endLine: 17 });
    // the commit a 9.0.x index kept: the base, which no longer matches the lines
    const { openAspectGraph, closeAspectGraph } = await import('../../../paradigm-mcp/src/utils/aspect-graph.js');
    const db = await openAspectGraph(root);
    db.run('UPDATE anchors SET materialized_at_commit = ? WHERE aspect_id = ?', [base, '~alpha']);
    closeAspectGraph(db, root);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', lines(3, 'more') + lines(5, 'above') + lines(9, 'filler') + ALPHA);
    commit('shift two');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 18, endLine: 20 });
  });

  it('an accept with an uncommitted edit stores no commit, and the shift after a commit is shifted', async () => {
    write('.purpose', PURPOSE_1);
    write('src/a.ts', ALPHA);
    commit('base');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', ALPHA.replace('alpha = 1', 'alpha = 9'));
    await driftAcceptCommand('alpha', { root });
    expect(await storedCommit()).toBeNull();
    commit('accept with the edit');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', 'const top = 0;\nconst top2 = 0;\n' + ALPHA.replace('alpha = 1', 'alpha = 9'));
    commit('shift after accept');
    expect(await check()).toMatchObject({ status: 'shifted', startLine: 3, endLine: 4, autoHealed: true });
  });

  it('the baseline text at two places cannot be judged: ambiguous, which counts as drift, never clean', async () => {
    write('.purpose', PURPOSE_10);
    write('src/a.ts', lines(9, 'filler') + ALPHA);
    commit('base');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', ALPHA + lines(4, 'gap') + ALPHA + lines(9, 'filler'));
    commit('twice');
    const d = await check();
    expect(d.status).toBe('ambiguous');
    const parsed = JSON.parse(captured.slice(captured.indexOf('{')));
    expect(parsed.driftedCount).toBe(1);
  });
});
