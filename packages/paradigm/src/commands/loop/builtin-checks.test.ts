// @covers #loop-cli:checker-corrections
/**
 * The loop builtins as a checker: a drift check never passes without data, a flow check reads the .purpose flows,
 * and a project the checker cannot read is an error (exit 2), never a pass or a fail.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { runLoopBuiltin, loopBuiltinCommand } from './index.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';

const NO_DATA = "this project's aspect data has not been built";
const NO_FILES = 'This project has no Paradigm files, so this check has nothing to look at.';

let root: string;
let stdout: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const dbPath = () => path.join(root, '.paradigm', 'aspect-graph.db');
const git = (args: string[]) =>
  spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });

/** A .purpose with one aspect anchored to lines 1-2 of src/a.ts, and one anchored to src/b.ts. */
const ASPECTS = `name: demo
description: checker fixture
aspects:
  ~alpha:
    description: alpha aspect
    anchors:
      - src/a.ts:1-2
  ~beta:
    description: beta aspect
    anchors:
      - src/b.ts:1-2
`;

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\nconst alphaThree = 3;\n';
const BETA = 'const beta = 1;\nconst betaTwo = 2;\nconst betaThree = 3;\n';

/** paradigm.reindex writes .paradigm/aspect-graph.db from the .purpose files (the same code the CLI runs). */
async function reindex(): Promise<void> {
  const r = await runLoopBuiltin('paradigm.reindex', root);
  expect(r.error).toBeUndefined();
  expect(fs.existsSync(dbPath())).toBe(true);
}

/** The first drift check in a project records each line anchor's baseline hash and saves it (the CLI and MCP check do). */
async function recordBaseline(): Promise<void> {
  const db = await openAspectGraph(root);
  checkDrift(db, root, undefined, false);
  closeAspectGraph(db, root);
}

const lastJson = () => JSON.parse(stdout.slice(stdout.indexOf('{')));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-checks-'));
  stdout = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c: any) => { stdout += String(c); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: any) => true);
  process.exitCode = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a check writes only inside the project it reads', () => {
  it('paradigm.reindex writes nothing under the user home folder', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    // the test setup points HOME and the learning home at temp folders: both are pointed at one canary folder here
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-checks-home-'));
    const saved = { HOME: process.env.HOME, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };
    process.env.HOME = home;
    process.env.PARADIGM_LEARNING_HOME = path.join(home, 'learning');
    try {
      const r = await runLoopBuiltin('paradigm.reindex', root);
      expect(r.error).toBeUndefined();
      expect(fs.readdirSync(home, { recursive: true })).toEqual([]);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('paradigm.drift is a check, not a pass, when it has no data', () => {
  it('exits 2 with the not-built reason when there is no aspect database, and creates none', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, error: NO_DATA });
    await loopBuiltinCommand('paradigm.drift', { root, json: true });
    expect(process.exitCode).toBe(2);
    expect(lastJson()).toMatchObject({ error: NO_DATA });
    expect(fs.existsSync(dbPath())).toBe(false);
  });

  it('exits 2 with the not-built reason when the database has zero anchors', async () => {
    write('.purpose', 'name: demo\ndescription: no anchors\naspects:\n  ~alpha:\n    description: alpha aspect\n');
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, error: NO_DATA });
  });

  it('exits 2 when an anchor has no recorded baseline, never a pass', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, passed: 0, error: expect.stringContaining('baseline') });
  });

  it('honours symbols: only the named aspects are checked', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('src/b.ts', 'totally different\ncontent\nnow\n');
    const all = await runLoopBuiltin('paradigm.drift', root);
    expect(all.failed).toBe(1);
    const only = await runLoopBuiltin('paradigm.drift', root, { symbols: ['~alpha'] });
    expect(only).toMatchObject({ ok: true, passed: 1, failed: 0 });
    expect((only.result as { totalAnchors: number }).totalAnchors).toBe(1);
  });

  it('exits 2 when the named symbols have no code anchor, never a pass', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    const r = await runLoopBuiltin('paradigm.drift', root, { symbols: ['$not-an-aspect'] });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('no code anchor') });
  });

  it('exits 2 for an anchor only git could place (its lines moved after it was recorded), never a pass', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    expect(git(['init', '-q']).status).toBe(0);
    expect(git(['add', '-A']).status).toBe(0);
    expect(git(['commit', '-q', '-m', 'base']).status).toBe(0);
    await reindex();
    await recordBaseline();
    write('src/a.ts', `// header one\n// header two\n${ALPHA}`);
    expect(git(['add', '-A']).status).toBe(0);
    expect(git(['commit', '-q', '-m', 'shift']).status).toBe(0);
    const r = await runLoopBuiltin('paradigm.drift', root, { symbols: ['~alpha'] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/only git/);
    expect(r.passed).toBe(0);
  });
});

describe('paradigm.flow-check reads flows from the .purpose files, not from a saved index', () => {
  const FLOW = `name: demo
description: flow fixture
flows:
  checkout-flow:
    description: fixture flow
    steps:
      - action: validate the cart
        symbol: ^cart-valid
      - action: take payment
        symbol: '!payment-taken'
`;

  it('finds a flow defined only in a .purpose file, with no flow-index.json', async () => {
    write('.purpose', FLOW);
    expect(fs.existsSync(path.join(root, '.paradigm', 'flow-index.json'))).toBe(false);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(JSON.stringify(r)).toContain('$checkout-flow');
    expect(r.error).toBeUndefined();
  });

  it('gives no answer from an old flow-index.json whose flow is gone from the .purpose files', async () => {
    write('.purpose', FLOW);
    write('.paradigm/flow-index.json', JSON.stringify({
      version: '1.0',
      generatedAt: '2020-01-01T00:00:00.000Z',
      flows: { '$old-flow': { id: '$old-flow', description: 'stale', steps: [{ id: 's1', action: 'old', symbol: '^old-gate' }], definedIn: '.purpose' } },
      symbolToFlows: { '^old-gate': ['$old-flow'] },
    }));
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(JSON.stringify(r)).not.toContain('old-flow');
    const affected = await runLoopBuiltin('paradigm.flow-affected', root, { symbol: '^old-gate' });
    expect(JSON.stringify(affected)).not.toContain('old-flow');
  });
});

describe('a project the checker cannot read is an error (exit 2)', () => {
  it('a project format newer than the checker reads exits 2 with a plain reason', async () => {
    write('.purpose', ASPECTS);
    write('.paradigm/migrate.yaml', 'version: "2.0"\ncliVersion: 9.9.0\nlastMigrated: "2026-12-25T00:00:00.000Z"\napplied: []\n');
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('newer than this checker reads') });
    await loopBuiltinCommand('paradigm.purpose-validate', { root, json: true });
    expect(process.exitCode).toBe(2);
  });

  it('a project with no Paradigm files exits 2 with the plain reason', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-checks-empty-'));
    try {
      const r = await runLoopBuiltin('paradigm.purpose-validate', empty);
      expect(r).toMatchObject({ ok: false, error: NO_FILES });
      await loopBuiltinCommand('paradigm.drift', { root: empty, json: true });
      expect(process.exitCode).toBe(2);
      expect(lastJson()).toMatchObject({ error: NO_FILES });
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});
