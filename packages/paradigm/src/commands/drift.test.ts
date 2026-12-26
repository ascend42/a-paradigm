// @covers #AspectGraph:drift-offline-checker
/**
 * `paradigm drift accept <aspect-id>` (N3): a reviewed edit is accepted per named aspect, the lines and hashes it prints are
 * the ones it writes, and an aspect with an anchor it cannot read is refused with nothing written. `paradigm drift check`
 * (CLI) moves an anchor in the database only when its .purpose file was patched.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { spawnSync } from 'child_process';
import { driftAcceptCommand, driftCheckCommand } from './drift.js';
import { runLoopBuiltin } from './loop/index.js';
import { rebuildStaticFiles } from '../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph } from '../../../paradigm-mcp/src/utils/aspect-graph.js';

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\nconst alphaThree = 3;\n';
const EDITED = 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n';
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
const ALPHA_PURPOSE = 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-2\n';

let root: string;
let captured: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const git = (args: string[]) =>
  spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });

/** The stored exact hash and lines of every anchor of an aspect. */
async function stored(aspectId: string): Promise<Array<{ file: string; start: number; end: number; hash: string | null }>> {
  const db = await openAspectGraph(root);
  const rows = db.exec('SELECT file_path, start_line, end_line, content_hash FROM anchors WHERE aspect_id = ?', [aspectId])[0]?.values ?? [];
  closeAspectGraph(db, root);
  return rows.map((r) => ({ file: r[0] as string, start: r[1] as number, end: r[2] as number, hash: r[3] as string | null }));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-cmd-'));
  captured = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c: any) => { captured += String(c); return true; });
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { captured += a.join(' ') + '\n'; });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { captured += a.join(' ') + '\n'; });
  vi.spyOn(process.stderr, 'write').mockImplementation((c: any) => { captured += String(c); return true; });
  process.exitCode = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm drift accept <aspect-id> records a reviewed edit as the baseline (N3)', () => {
  it('after a reviewed edit, accept names each anchor with its lines and both hashes, and the loop checker then passes', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    const oldHash = sha(ALPHA.split('\n').slice(0, 2).join('\n'));
    write('src/a.ts', EDITED);
    const newHash = sha(EDITED.split('\n').slice(0, 2).join('\n'));
    expect((await runLoopBuiltin('paradigm.drift', root)).failed).toBe(1);

    await driftAcceptCommand('alpha', { root });

    expect(captured).toContain('src/a.ts:1-2');
    expect(captured).toContain(oldHash);
    expect(captured).toContain(newHash);
    expect(await stored('~alpha')).toEqual([{ file: 'src/a.ts', start: 1, end: 2, hash: newHash }]);
    expect(await runLoopBuiltin('paradigm.drift', root)).toMatchObject({ ok: true, passed: 1, failed: 0 });
    expect(process.exitCode).toBe(0);
  });

  it('an aspect with an anchor it cannot read is refused, and nothing for the aspect is written', async () => {
    if (process.getuid?.() === 0) return; // root reads every folder, so there is nothing to refuse
    write('.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-2\n      - locked/c.ts:1-2\n');
    write('src/a.ts', ALPHA);
    write('locked/c.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    const before = await stored('~alpha');
    write('src/a.ts', EDITED);
    fs.chmodSync(path.join(root, 'locked'), 0o000);
    try {
      await driftAcceptCommand('alpha', { root });
    } finally {
      fs.chmodSync(path.join(root, 'locked'), 0o755);
    }
    expect(process.exitCode).toBe(1);
    expect(captured).toContain('locked/c.ts:1-2 cannot be read');
    expect(await stored('~alpha')).toEqual(before);
  });

  it('an aspect the project does not define is refused, and no aspect is accepted by default', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    await driftAcceptCommand('nope', { root });
    expect(process.exitCode).toBe(1);
    expect(captured).toContain('~nope has no code anchor');
  });
});

describe('a drift accept is recorded where a person sees it, and shows the changed text (accept visibility)', () => {
  const LOG = '.paradigm/events/drift-accepts.jsonl';

  it('writes one record per anchor (aspect, path, lines, both hashes, time) that survives a reindex', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    await driftAcceptCommand('alpha', { root });

    const lines = fs.readFileSync(path.join(root, LOG), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      aspect: '~alpha',
      path: 'src/a.ts',
      startLine: 1,
      endLine: 2,
      oldHash: sha(ALPHA.split('\n').slice(0, 2).join('\n')),
      newHash: sha(EDITED.split('\n').slice(0, 2).join('\n')),
    });
    expect(typeof JSON.parse(lines[0]).at).toBe('string');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    expect(fs.readFileSync(path.join(root, LOG), 'utf8')).toBe(lines.join('\n') + '\n');
  });

  it('prints the old and the new text when git still has the old text', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    git(['init', '-q']);
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'base']);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    await driftAcceptCommand('alpha', { root });
    expect(captured).toContain('old text');
    expect(captured).toContain('const alpha = 1;');
    expect(captured).toContain('new text');
    expect(captured).toContain('const alpha = 9;');
    expect(captured).not.toContain('only the hashes are known');
  });

  it('says only the hashes are known when no git copy of the old text can be found', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    await driftAcceptCommand('alpha', { root });
    expect(captured).toContain('the old text was not found in git, so only the hashes are known');
  });

  it('drift check shows the latest accepts, briefly', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    await driftAcceptCommand('alpha', { root });
    captured = '';
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await driftCheckCommand({ json: false, autoHeal: false });
    expect(captured).toContain('Recent accepts');
    expect(captured).toContain('~alpha src/a.ts:1-2');
  });
});

describe('the accept record cannot hide drift, and a refused record refuses the accept (review S1-S3)', () => {
  const LOG = '.paradigm/events/drift-accepts.jsonl';

  it('a record path that cannot be read does not hide drift: drift check --json still reports the edited anchor (S1)', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    fs.mkdirSync(path.join(root, LOG), { recursive: true });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await driftCheckCommand({ json: true, autoHeal: false });
    const parsed = JSON.parse(captured.slice(captured.indexOf('{')));
    expect(parsed).toMatchObject({ driftedCount: 1 });
    expect(parsed.error).toBeUndefined();
  });

  it('a record that cannot be written refuses the accept: nothing is saved and the stored hash is unchanged (S2)', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', EDITED);
    const before = await stored('~alpha');
    fs.mkdirSync(path.join(root, LOG), { recursive: true });
    await driftAcceptCommand('alpha', { root });
    expect(process.exitCode).toBe(1);
    expect(captured).toContain('Nothing was accepted');
    expect(await stored('~alpha')).toEqual(before);
  });

  it('control characters in a record are not printed by drift check (S3)', async () => {
    write('.purpose', ALPHA_PURPOSE);
    write('src/a.ts', ALPHA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    const bad = { at: '2026-12-25T00:00:00Z\u001b]0;x\u0007', aspect: '~al\u001b[31mpha\u0007', path: 'src/a.ts\n\u001b[2J', startLine: 1, endLine: 2, oldHash: null, newHash: 'h' };
    write(LOG, `${JSON.stringify(bad)}\n`);
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await driftCheckCommand({ json: false, autoHeal: false });
    expect(captured).toContain('pha');
    expect(captured).not.toContain('\u001b[31m');
    expect(captured).not.toContain('\u001b[2J');
    expect(captured).not.toContain('\u0007');
  });
});

describe('paradigm drift check (CLI) moves an anchor in the database only when its .purpose file was patched (N3)', () => {
  it('a shifted anchor whose .purpose text cannot be patched keeps its database lines and is not reported healed', async () => {
    write('.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:3-4\n');
    write('src/a.ts', ALPHA);
    git(['init', '-q']);
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'base']);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:30-40\n');
    write('src/a.ts', `const top = 0;\nconst top2 = 0;\n${ALPHA}`);
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'shift']);
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    await driftCheckCommand({ json: true, autoHeal: true });

    const details = JSON.parse(captured.slice(captured.indexOf('{'))).details as Array<{ status: string; autoHealed?: boolean }>;
    expect(details[0]).toMatchObject({ status: 'shifted', autoHealed: false });
    expect((await stored('~alpha'))[0]).toMatchObject({ start: 3, end: 4 });
  });
});
