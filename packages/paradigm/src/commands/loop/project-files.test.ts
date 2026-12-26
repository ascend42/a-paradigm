// @covers #loop-cli:checker-corrections
/**
 * Every project file the checker reads by path goes through one reader (item 1): a linked file, a linked folder and a named
 * pipe are refused with their path and the check says it could not judge (exit 2); nothing outside the project is read or
 * echoed, and a pipe never blocks the check.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { runLoopBuiltin } from './index.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\n';
const PURPOSE = 'name: t\ndescription: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-2\n';
const SECRET_FLOW = 'name: s\ndescription: s\nflows:\n  secret-flow:\n    description: outside\n    steps: [\'#outside\', \'^outside-gate\']\n';
const PORTAL = "version: '1.0'\ngates:\n  ^outside-gate:\n    description: g\n";

let root: string;
let outer: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const fifo = (rel: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  expect(spawnSync('mkfifo', [path.join(root, rel)]).status).toBe(0);
};

beforeEach(() => {
  outer = fs.mkdtempSync(path.join(os.tmpdir(), 'pfiles-outer-'));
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

/** A project every check can judge, with a baseline: each case below then spoils one file of it. */
async function project(): Promise<void> {
  write('.purpose', `${PURPOSE}flows:\n  own-flow:\n    description: f\n    steps: ['^own-gate']\n`);
  write('portal.yaml', "version: '1.0'\ngates:\n  ^own-gate:\n    description: g\n");
  write('src/a.ts', ALPHA);
  await rebuildStaticFiles(root, undefined, { machineHome: false });
  const db = await openAspectGraph(root);
  checkDrift(db, root, undefined, false);
  closeAspectGraph(db, root);
}
const SECRET = 'secret-word';
/** The three things a file must not be, each put at `rel`. */
const SPOIL: Record<string, (rel: string) => void> = {
  'a link out of the project': (rel) => {
    fs.writeFileSync(path.join(outer, 'outside'), `name: ${SECRET}\ndescription: ${SECRET}\nflows:\n  ${SECRET}:\n    steps: ['#${SECRET}']\n`);
    fs.symlinkSync(path.join(outer, 'outside'), path.join(root, rel));
  },
  'a folder': (rel) => fs.mkdirSync(path.join(root, rel)),
  'a named pipe': (rel) => fifo(rel),
};
/** Each kind of project file, and a check that reads it. */
const FILES: Array<{ rel: string; check: string }> = [
  { rel: 'sub/.purpose', check: 'paradigm.flow-check' },
  { rel: 'sub/.purpose', check: 'paradigm.purpose-validate' },
  { rel: '.paradigm/flows.yaml', check: 'paradigm.flow-check' },
  { rel: 'portal.yaml', check: 'paradigm.flow-check' },
  { rel: 'sub/portal.yaml', check: 'paradigm.flow-check' },
  { rel: '.paradigm/config.yaml', check: 'paradigm.flow-check' },
  { rel: '.paradigm/aspect-graph.db', check: 'paradigm.drift' },
  { rel: 'src/a.ts', check: 'paradigm.drift' },
  { rel: 'sub/.purpose', check: 'paradigm.reindex' },
  { rel: '.gitignore', check: 'paradigm.reindex' },
  { rel: '.paradigm/aspect-graph.db', check: 'paradigm.reindex' },
];

describe('a project file that is not a regular file inside the project is refused with its path (item 1)', () => {
  it('the project itself is judged by every check', async () => {
    await project();
    for (const check of new Set(FILES.map((f) => f.check))) expect((await runLoopBuiltin(check, root)).error, check).toBeUndefined();
  }, 30_000);

  // a folder named like a .purpose, a portal or a gate file is not one: the walk looks for files
  const cases = FILES.flatMap((f) => Object.keys(SPOIL).map((form) => ({ ...f, form })))
    .filter((c) => !(c.form === 'a folder' && c.rel.startsWith('sub/')));
  it.each(cases)('$rel is $form: $check could not judge, and says nothing of what it holds', async ({ rel, check, form }) => {
    await project();
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.rmSync(path.join(root, rel), { force: true });
    SPOIL[form](rel);
    const r = await runLoopBuiltin(check, root);
    expect(r).toMatchObject({ ok: false, passed: 0, failed: 0 });
    expect(r.error).toContain(rel);
    expect(JSON.stringify(r)).not.toContain(SECRET);
  }, 15_000);

  it('a file over the size limit is refused with its path', async () => {
    await project();
    write('.paradigm/flows.yaml', `flows: {}\n#${'x'.repeat(8 * 1024 * 1024)}\n`);
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('.paradigm/flows.yaml is larger than');
  }, 15_000);

  it('an old index is not replaced by a reindex that could not read a file', async () => {
    await project();
    const before = fs.readFileSync(path.join(root, '.paradigm', 'scan-index.json'), 'utf8');
    fifo('sub/.purpose');
    expect((await runLoopBuiltin('paradigm.reindex', root)).ok).toBe(false);
    expect(fs.readFileSync(path.join(root, '.paradigm', 'scan-index.json'), 'utf8')).toBe(before);
  }, 15_000);
});

describe('a folder that is a link out of the project (item 1)', () => {
  it('is not walked: the .purpose and the portal in it are not part of the check', async () => {
    await project();
    fs.mkdirSync(path.join(outer, 'ext'));
    fs.writeFileSync(path.join(outer, 'ext', '.purpose'), SECRET_FLOW);
    fs.writeFileSync(path.join(outer, 'ext', 'portal.yaml'), PORTAL);
    fs.symlinkSync(path.join(outer, 'ext'), path.join(root, 'ext'));
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r).toMatchObject({ ok: true, passed: 1, failed: 0 });
    expect(JSON.stringify(r)).not.toContain('secret-flow');
  }, 15_000);

  it('in the place of .paradigm: the files read through it are refused', async () => {
    await project();
    write('.paradigm/flows.yaml', 'flows:\n  secret-flow:\n    steps: [\'#x\']\n');
    fs.renameSync(path.join(root, '.paradigm'), path.join(outer, 'para'));
    fs.symlinkSync(path.join(outer, 'para'), path.join(root, '.paradigm'));
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('.paradigm/');
    expect(JSON.stringify(r)).not.toContain('secret-flow');
    expect((await runLoopBuiltin('paradigm.drift', root)).error).toContain('.paradigm/');
  }, 15_000);

  it('named by an include of portal.yaml: refused by its path', async () => {
    await project();
    fs.mkdirSync(path.join(outer, 'gates'));
    fs.writeFileSync(path.join(outer, 'gates', 'g.gate'), 'id: secret-gate\ndescription: outside\n');
    fs.symlinkSync(path.join(outer, 'gates'), path.join(root, 'gates'));
    write('portal.yaml', "version: '1.0'\ninclude: ['gates/*.gate']\ngates:\n  ^own-gate:\n    description: g\n");
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toContain('gates');
    expect(JSON.stringify(r)).not.toContain('secret-gate');
  }, 15_000);
});

describe('a linked folder that an include pattern only passes by (item 1)', () => {
  it('is not walked: the gate files beside it count and the ones in it do not', async () => {
    await project();
    fs.mkdirSync(path.join(outer, 'gates'));
    fs.writeFileSync(path.join(outer, 'gates', 'g.gate'), 'id: secret-gate\ndescription: outside\n');
    write('gates/own/g.gate', 'id: beside-gate\ndescription: inside\n');
    fs.symlinkSync(path.join(outer, 'gates'), path.join(root, 'gates', 'ext'));
    write('portal.yaml', "version: '1.0'\ninclude: ['gates/*/g.gate']\ngates:\n  ^own-gate:\n    description: g\n");
    const r = await runLoopBuiltin('paradigm.flow-check', root);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, passed: 1 });
  }, 15_000);
});

describe('outside a check, a refused file is a warning that names it (item 1)', () => {
  it('the ordinary reindex finishes without the file and warns with its path', async () => {
    await project();
    fs.mkdirSync(path.join(root, 'sub'));
    fs.writeFileSync(path.join(outer, 'secret.purpose'), SECRET_FLOW);
    fs.symlinkSync(path.join(outer, 'secret.purpose'), path.join(root, 'sub', '.purpose'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    const said = warn.mock.calls.flat().join('\n');
    expect(said).toContain('sub/.purpose is outside the project');
    expect(said).not.toContain('secret-flow');
    expect(fs.readFileSync(path.join(root, '.paradigm', 'scan-index.json'), 'utf8')).not.toContain('secret-flow');
  }, 15_000);
});
