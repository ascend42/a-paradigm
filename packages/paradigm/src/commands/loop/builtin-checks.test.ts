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

/** Removes every recorded baseline, as a database built without one has them. */
async function clearBaselines(): Promise<void> {
  const db = await openAspectGraph(root);
  db.run('UPDATE anchors SET content_hash = NULL, normalized_hash = NULL');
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
    const saved = { HOME: process.env.HOME, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
    process.env.HOME = home;
    process.env.PARADIGM_LEARNING_HOME = path.join(home, 'learning');
    process.env.XDG_STATE_HOME = path.join(home, 'state');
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
    await clearBaselines();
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

const PORTAL = "version: '1.0'\ngates:\n  ^cart-valid:\n    description: the cart is valid\n";
const FLOW_A = 'name: a\ndescription: a\nflows:\n  checkout-flow:\n    description: f\n    steps:\n      - action: check\n        symbol: ^cart-valid\n';

describe('the checker judges every name it was given, and its data is current', () => {
  it('exits 2 naming each requested symbol that has no anchor, never passing the rest (B3)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    const r = await runLoopBuiltin('paradigm.drift', root, { symbols: ['~alpha', '~typo'] });
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0 });
    expect(r.error).toContain('~typo');
  });

  it('exits 2 when the aspect data is older than the .purpose files (B4)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('.purpose', ASPECTS.replace('- src/a.ts:1-2', '- src/a.ts:1-3'));
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0, error: expect.stringContaining('aspect data is out of date') });
  });

  it('a reindex keeps the baseline, so drift passes straight after it (I2)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: true, passed: 2, failed: 0 });
  });

  it('an edited anchor is modified after a reindex, because the kept baseline still judges it (I2)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    await reindex();
    write('src/a.ts', 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, failed: 1 });
  });

  it('a reindex records the baseline of a new anchor, so drift can judge it at once (I2)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: true, passed: 2, failed: 0 });
  });
});

describe('a check that cannot judge is an error, never a pass or a fail (B7, B8, B9, B10, I4, I5)', () => {
  it('a .purpose file that does not parse makes flow-check exit 2 and names the file (B7)', async () => {
    write('a/.purpose', FLOW_A);
    write('b/.purpose', 'name: b\nflows: [ : broken\n');
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toMatch(/b\/\.purpose/);
  });

  it('a project whose only .purpose does not parse is reported as that file, not as having no Paradigm files (B7)', async () => {
    write('.purpose', 'name: [broken\n');
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    // a finding (exit 1): the file is judged invalid and named in the result
    expect(r).toMatchObject({ ok: false, failed: 1 });
    expect(r.error).toBeUndefined();
    expect(JSON.stringify(r.result)).toContain('.purpose');
    expect(JSON.stringify(r.result)).not.toContain('no Paradigm files');
  });

  it('a drift check with a broken .purpose elsewhere in the project exits 2 (B7)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('c/.purpose', 'name: [broken\n');
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.error).toMatch(/c\/\.purpose/);
  });

  it('a portal.yaml that does not parse exits 2 for flow-check, not a list of missing gates (B8)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', 'gates: [broken\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toMatch(/portal\.yaml/);
  });

  it('a flows.yaml with only an empty flow exits 2: nothing was judged (B8)', async () => {
    write('.purpose', ASPECTS);
    write('.paradigm/flows.yaml', 'flows:\n  $x:\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toBeDefined();
  });

  it('a flow with no usable steps is named, not left out of a check that passes the others (B8)', async () => {
    write('.purpose', `${FLOW_A}  empty-flow:\n    description: no steps\n    steps: []\n`);
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('empty-flow');
  });

  it('purpose-validate with a .paradigm folder and no .purpose files exits 2 (B9)', async () => {
    write('.paradigm/config.yaml', "version: '1.0'\nproject: demo\n");
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r.error).toBeDefined();
  });

  it('flow-affected with no symbol, or one the project does not have, exits 2 (B9)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    expect((await runLoopBuiltin('paradigm.flow-affected', root, {})).error).toBeDefined();
    expect((await runLoopBuiltin('paradigm.flow-affected', root, { symbol: '^typo-gate' })).error).toBeDefined();
  });

  it('flow-affected for a known symbol with no affected flow still passes (B9)', async () => {
    write('.purpose', `${ASPECTS}flows:\n  checkout-flow:\n    description: f\n    steps:\n      - action: check\n        symbol: ^cart-valid\n`);
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-affected', root, { symbol: '~alpha' });
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
  });

  it('ripple with a symbol the project does not index exits 2, as the CLI does (B9)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.ripple', root, { symbol: '^not-indexed-here' });
    expect(r.error).toBeDefined();
  });

  it('a reindex whose aspect-graph step fails exits 2, never success (B10)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    write('.paradigm/aspect-graph.db', 'not a sqlite database at all\n');
    const r = await runLoopBuiltin('paradigm.reindex', root);
    expect(r.error).toMatch(/aspect/);
  });

  it('a migrate.yaml whose version is not a format number exits 2 (I4)', async () => {
    write('.purpose', ASPECTS);
    write('.paradigm/migrate.yaml', 'version: v2\ncliVersion: 9.0.0\napplied: []\n');
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r.error).toMatch(/migrate\.yaml/);
  });

  it('an anchor the check cannot judge is counted with the rest, so a known failure stays visible (I5)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('src/a.ts', `new top\nnew second\n${ALPHA}`);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.error).toMatch(/1 of 2/);
  });
});
