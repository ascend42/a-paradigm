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
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';
import { loopTemplate, LOOP_TEMPLATE_NAMES, type LoopTemplateName } from '../../../../paradigm-mcp/src/utils/loop-templates.js';
import * as yaml from 'js-yaml';

const NO_DATA = "this project's aspect data has not been built; run paradigm reindex in the project";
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

describe('the not-built and no-baseline reasons say what a person does next (Q3)', () => {
  it('a project with no aspect database says to run paradigm reindex in the project', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.error).toBe("this project's aspect data has not been built; run paradigm reindex in the project");
  });

  it('an anchor with no baseline says to review the code, then run paradigm reindex in a terminal', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.error).toContain(
      'src/a.ts:1-2 has no recorded baseline, so its drift cannot be judged. Run paradigm reindex in a terminal: it records the text as it is now, so review the code first. A loop\'s own reindex does not record one.',
    );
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

  it('a reindex by the checker records no baseline, so drift with no earlier data exits 2, never passes unchecked', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0 });
    expect(r.error).toContain('no recorded baseline');
  });

  it('edit, reindex by the checker, drift: the edit is modified (exit 1), not taken as the baseline', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('src/a.ts', 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    await reindex();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, failed: 1 });
  });

  it('a reindex reports the baselines it newly recorded, and the aspect each belongs to (I2)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    const first = await rebuildStaticFiles(root, undefined, { machineHome: false });
    expect(first.aspectGraphStats?.baselinesRecorded).toEqual({ count: 2, aspects: ['~alpha', '~beta'] });
    const db = await openAspectGraph(root);
    db.run('UPDATE anchors SET content_hash = NULL, normalized_hash = NULL WHERE aspect_id = ?', ['~beta']);
    closeAspectGraph(db, root);
    const second = await rebuildStaticFiles(root, undefined, { machineHome: false });
    expect(second.aspectGraphStats?.baselinesRecorded).toEqual({ count: 1, aspects: ['~beta'] });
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

/** An aspect in a folder below the root whose anchor is written relative to that .purpose file (the writer's convention). */
const NESTED = `name: nested
aspects:
  ~gamma:
    description: gamma aspect
    anchors:
      - src/a.ts:1-2
`;

describe('paradigm.drift judges the project it runs in, not the place its data was built (N1)', () => {
  const copies: string[] = [];
  /** A copy of the project, with its aspect database, in a new folder. */
  const copyOf = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-copy-'));
    copies.push(dir);
    fs.cpSync(root, dir, { recursive: true });
    return dir;
  };
  afterEach(() => {
    for (const c of copies.splice(0)) fs.rmSync(c, { recursive: true, force: true });
  });

  it('an anchor whose inside file is gone is missing (exit 1), not outside the project (S4)', async () => {
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-outer-'));
    const first = root;
    root = path.join(outer, 'proj');
    try {
      fs.mkdirSync(root);
      write('sub/.purpose', 'name: s\ndescription: s\naspects:\n  ~gamma:\n    description: g\n    anchors:\n      - ../y/a.ts:1-2\n');
      write('y/a.ts', ALPHA);
      await reindex();
      await recordBaseline();
      fs.rmSync(path.join(root, 'y', 'a.ts'));
      const r = await runLoopBuiltin('paradigm.drift', root);
      expect(r).toMatchObject({ ok: false, failed: 1 });
    } finally {
      fs.rmSync(outer, { recursive: true, force: true });
      root = first;
    }
  });

  it('an anchor whose first candidate lies outside the project is skipped for the file inside it (N1)', async () => {
    // the anchor ../y/a.ts in sub/.purpose names <outer>/y/a.ts (outside the project) first and proj/y/a.ts second
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-outer-'));
    const first = root;
    root = path.join(outer, 'proj');
    try {
      fs.mkdirSync(root);
      write('sub/.purpose', 'name: s\ndescription: s\naspects:\n  ~gamma:\n    description: g\n    anchors:\n      - ../y/a.ts:1-2\n');
      write('y/a.ts', ALPHA);
      await reindex();
      await recordBaseline();
      fs.mkdirSync(path.join(outer, 'y'));
      fs.writeFileSync(path.join(outer, 'y', 'a.ts'), 'const other = 1;\n');
      const r = await runLoopBuiltin('paradigm.drift', root);
      expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
    } finally {
      fs.rmSync(outer, { recursive: true, force: true });
      root = first; // the shared afterEach removes the original folder
    }
  });

  it('an edit in a copy of the project is modified, not judged against the original folder (N1)', async () => {
    write('packages/x/.purpose', NESTED);
    write('packages/x/src/a.ts', ALPHA);
    await reindex();
    await recordBaseline();
    const copy = copyOf();
    fs.writeFileSync(path.join(copy, 'packages/x/src/a.ts'), 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    const r = await runLoopBuiltin('paradigm.drift', copy);
    expect(r).toMatchObject({ ok: false, failed: 1 });
  });

  it('an unedited copy still passes after the original folder is deleted (N1)', async () => {
    write('packages/x/.purpose', NESTED);
    write('packages/x/src/a.ts', ALPHA);
    await reindex();
    await recordBaseline();
    const copy = copyOf();
    fs.rmSync(root, { recursive: true, force: true });
    const r = await runLoopBuiltin('paradigm.drift', copy);
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
    expect(r.result).toMatchObject({ results: [expect.objectContaining({ status: 'clean' })] });
  });

  it('an edited copy is modified after the original folder is deleted, not missing (N1)', async () => {
    write('packages/x/.purpose', NESTED);
    write('packages/x/src/a.ts', ALPHA);
    await reindex();
    await recordBaseline();
    const copy = copyOf();
    fs.writeFileSync(path.join(copy, 'packages/x/src/a.ts'), 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    fs.rmSync(root, { recursive: true, force: true });
    const r = await runLoopBuiltin('paradigm.drift', copy);
    expect(r).toMatchObject({ ok: false, failed: 1 });
    expect(r.result).toMatchObject({ results: [expect.objectContaining({ status: 'modified' })] });
  });

  it('a file behind a folder that may not be read is unverified, never missing or modified (N1)', async () => {
    if (process.getuid?.() === 0) return; // root reads every folder, so there is nothing to refuse
    write('packages/x/.purpose', NESTED);
    write('packages/x/src/a.ts', ALPHA);
    await reindex();
    await recordBaseline();
    const copy = copyOf();
    const locked = path.join(copy, 'packages/x/src');
    fs.chmodSync(locked, 0o000);
    try {
      const r = await runLoopBuiltin('paradigm.drift', copy);
      expect(r.failed).toBe(0);
      expect(r.error).toContain('could not be judged');
    } finally {
      fs.chmodSync(locked, 0o755);
    }
  });
});

describe('a drift check that cannot judge some anchors still names the ones it knows changed (I5)', () => {
  it('an unverified anchor is reported beside a known modified one, so the change is not hidden (I5)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('src/a.ts', 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    const db = await openAspectGraph(root);
    db.run("UPDATE anchors SET content_hash = NULL, normalized_hash = NULL WHERE file_path = 'src/b.ts'");
    closeAspectGraph(db, root);
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('could not be judged');
    expect(r.error).toContain('known to have changed: ~alpha src/a.ts:1-2 (modified)');
  });

  it('symbols given as an empty list is named as such, not as data that is not built (I5)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    const r = await runLoopBuiltin('paradigm.drift', root, { symbols: [] });
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0 });
    expect(r.error).toContain('symbols is empty');
    expect(r.error).not.toContain('not been built');
  });
});

describe('a reindex while a .purpose file is broken keeps that file\'s baselines (N2)', () => {
  it('break a .purpose, edit the anchored code, reindex, repair, reindex: drift still says modified (N2)', async () => {
    write('.purpose', ASPECTS);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('.purpose', 'name: [unclosed\n');
    write('src/a.ts', 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    write('.purpose', ASPECTS);
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, failed: 1 });
  });
});

describe('a flow check names every flow it did not judge, and every name it was given (N4)', () => {
  it('a flows.yaml flow with a description and no steps is named, never a pass beside the judged flows (N4)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $documented:\n    description: has no steps\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$documented');
  });

  it('a flows.yaml flow with an empty steps list is named (N4)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $empty:\n    description: no steps\n    steps: []\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$empty');
  });

  it('a flows.yaml step with a gate symbol and no type is named, its gate is not silently unchecked (N4)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $checkout:\n    description: c\n    steps:\n      - type: action\n        symbol: "@check"\n      - symbol: ^gone\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$checkout');
  });

  it('a flows: with nothing under it holds no flows, so the flows that are there are judged (S5)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

  it('a flowId that only the prototype has (constructor) is not a flow, never a pass (N4)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root, { flowId: 'constructor' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('constructor');
  });

  it('a flowId that is not a string is refused (N4)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root, { flowId: 3 });
    expect(r.error).toBeDefined();
  });

  it('purpose-validate with no .purpose file exits 2 even when portal.yaml has a warning to report (N4)', async () => {
    write('.paradigm/.keep', '');
    write('portal.yaml', "version: '1.0'\ngates:\n  ^cart-valid:\n    description: the cart is valid\n");
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r.error).toContain('no .purpose files');
  });
});

describe('a flow check of one flow is not refused by another flow it did not judge (R2)', () => {
  it('flowId names one flow: an unrelated flow with no steps does not refuse it', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $empty:\n    description: no steps\n    steps: []\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root, { flowId: '$checkout-flow' });
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

  it('flowId names the unjudged flow itself: it is not a pass', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $empty:\n    description: no steps\n    steps: []\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root, { flowId: '$empty' });
    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
  });

  it('without flowId every unjudged flow is still named (R2 keeps the whole-project check)', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $empty:\n    description: no steps\n    steps: []\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$empty');
    expect(r.error).toContain('A flowId names one flow to check on its own');
  });
});

describe('a flows.yaml step the checker would not judge is named, and a flows.yaml that is not a mapping is an error (R3)', () => {
  it('an action step whose symbol is a gate (^) is named, not counted as checked', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $checkout:\n    description: c\n    steps:\n      - type: action\n        symbol: ^gone\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$checkout');
    expect(r.error).toContain('^gone');
  });

  it('a gate step whose symbol has no ^ prefix is named, not skipped', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $checkout:\n    description: c\n    steps:\n      - type: gate\n        symbol: gone\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$checkout');
    expect(r.error).toContain('gone');
  });

  it('a gate step with no symbol is named', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  $checkout:\n    description: c\n    steps:\n      - type: gate\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('$checkout');
  });

  it('flows written as a list exits 2 and names flows.yaml, never counts the list entries as flows', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows:\n  - name: checkout\n    steps: []\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('flows.yaml');
    expect(r.ok).toBe(false);
  });

  it('flows written as text exits 2 and names flows.yaml', async () => {
    write('.purpose', FLOW_A);
    write('portal.yaml', PORTAL);
    write('.paradigm/flows.yaml', 'flows: checkout\n');
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('flows.yaml');
  });
});

describe('flows in .purpose files in nested folders, with and without $, and steps written as symbols (item 7)', () => {
  const NESTED_A = 'name: a\ndescription: a\nflows:\n  auto-work-check:\n    description: f\n    steps: [\'#supervisor\', \'^app-gate\']\n';
  const NESTED_B = 'name: b\ndescription: b\nflows:\n  $tainted-guard:\n    description: g\n    steps: [\'#guard\']\n';
  const GATE_PORTAL = "version: '1.0'\ngates:\n  ^app-gate:\n    description: the app gate\n";

  it('a flow in a nested .purpose, named without $, is judged by flowId', async () => {
    write('packages/app/.purpose', NESTED_A);
    write('portal.yaml', GATE_PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root, { flowId: '$auto-work-check' });
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
  });

  it('flows with and without $ in nested folders are all judged when no flowId is given', async () => {
    write('packages/app/.purpose', NESTED_A);
    write('packages/guard/.purpose', NESTED_B);
    write('portal.yaml', GATE_PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, passed: 2, failed: 0 });
  });

  it('a project with no flow at all says what to define and that the template names a flow (item 6)', async () => {
    write('.purpose', 'name: a\ndescription: a\ncomponents:\n  x:\n    description: x\n');
    write('portal.yaml', GATE_PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('defines no flow');
    expect(r.error).toContain('paradigm reindex');
  });

  it('a flow in a nested .purpose with no steps is named (exit 2), and a flowId still checks the others', async () => {
    write('packages/app/.purpose', NESTED_A);
    write('packages/voice/.purpose', 'name: v\ndescription: v\nflows:\n  voice-turn:\n    description: no steps yet\n');
    write('portal.yaml', GATE_PORTAL);
    const whole = await runLoopBuiltin('paradigm.flow-check', root);
    expect(whole.ok).toBe(false);
    expect(whole.error).toContain('$voice-turn');
    const one = await runLoopBuiltin('paradigm.flow-check', root, { flowId: '$auto-work-check' });
    expect(one).toMatchObject({ ok: true, passed: 1 });
  });
});

describe('a .purpose flow step the flow index drops is named by the checker (N4)', () => {
  it('a step that names a gate and has no action is named, not dropped while the other steps pass (N4)', async () => {
    write('.purpose', 'name: a\ndescription: a\nflows:\n  checkout-flow:\n    description: f\n    steps:\n      - action: check\n        symbol: ^cart-valid\n      - symbol: ^gone\n');
    write('portal.yaml', PORTAL);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('checkout-flow');
    expect(r.error).toContain('^gone');
  });
});

describe('every built-in node of every template can pass on a healthy project (R1)', () => {
  const FLOW_FIXTURE = `${ASPECTS}flows:\n  checkout-flow:\n    description: f\n    steps:\n      - action: check\n        symbol: ^cart-valid\n`;
  /** The exit code the CLI gives a builtin result (loopBuiltinCommand): 2 error, 1 fail, 0 pass. */
  const exitOf = (r: { error?: string; ok: boolean }) => (r.error ? 2 : r.ok ? 0 : 1);
  const builtinNodes = (name: LoopTemplateName) => {
    const doc = yaml.load(loopTemplate('probe-loop', name, { flow: '$checkout-flow' })) as { nodes: Array<{ id: string; builtin?: string; args?: Record<string, unknown> }> };
    return doc.nodes.filter((n) => n.builtin !== undefined);
  };

  it('each template builtin, with its own args, exits 0 on a healthy project', async () => {
    write('.purpose', FLOW_FIXTURE);
    write('portal.yaml', PORTAL);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    for (const name of LOOP_TEMPLATE_NAMES.filter((n) => n !== 'green' && n !== 'watch')) {
      for (const node of builtinNodes(name)) {
        const r = await runLoopBuiltin(node.builtin!, root, node.args ?? {});
        expect({ template: name, node: node.id, exit: exitOf(r), error: r.error }).toEqual({ template: name, node: node.id, exit: 0, error: undefined });
      }
    }
  });

  it('a flow named in drift symbols says what to change: drift checks aspects, not flows (R1)', async () => {
    write('.purpose', FLOW_FIXTURE);
    write('portal.yaml', PORTAL);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    const r = await runLoopBuiltin('paradigm.drift', root, { symbols: ['$checkout-flow'] });
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0 });
    expect(r.error).toContain('$checkout-flow is a flow');
    expect(r.error).toContain('remove it from symbols');
    expect(r.error).not.toContain('~$checkout-flow');
  });

  it('the default starter builtin (git.clean) exits 0 on a clean git project and not 0 with a change (R1)', () => {
    git(['init', '-q']);
    write('.paradigm/.keep', '');
    git(['add', '-A']);
    expect(git(['commit', '-q', '-m', 'start']).status).toBe(0);
    const doc = yaml.load(loopTemplate('probe-loop', undefined)) as { nodes: Array<{ builtin?: string; args?: Record<string, unknown> }> };
    const node = doc.nodes.find((n) => n.builtin !== undefined)!;
    expect(node.builtin).toBe('git.clean');
    return runLoopBuiltin(node.builtin!, root, node.args ?? {}).then((clean) => {
      expect(exitOf(clean)).toBe(0);
      write('dirty.txt', 'x');
      return runLoopBuiltin(node.builtin!, root, node.args ?? {}).then((dirty) => expect(exitOf(dirty)).not.toBe(0));
    });
  });

  it('each template builtin, with its own args, does not exit 0 on a broken project', async () => {
    write('.purpose', FLOW_FIXTURE);
    write('portal.yaml', PORTAL);
    write('src/a.ts', ALPHA);
    write('src/b.ts', BETA);
    await reindex();
    await recordBaseline();
    write('src/a.ts', 'const alpha = 9;\nconst alphaTwo = 9;\nconst alphaThree = 3;\n');
    write('portal.yaml', "version: '1.0'\ngates: {}\n");
    write('broken/.purpose', 'name: b\nflows: [ : broken\n');
    for (const name of LOOP_TEMPLATE_NAMES.filter((n) => n !== 'green' && n !== 'watch')) {
      for (const node of builtinNodes(name)) {
        const r = await runLoopBuiltin(node.builtin!, root, node.args ?? {});
        expect({ template: name, node: node.id, passed: exitOf(r) !== 0 }).toEqual({ template: name, node: node.id, passed: true });
      }
    }
  });
});
