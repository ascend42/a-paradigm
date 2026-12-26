// @covers #AspectGraph:drift-offline-checker
/**
 * One rule finds a baseline again, for the live check (MCP) and for `paradigm drift check` (CLI): git's line mapping, then
 * the text in the file; one place is shifted, several are ambiguous and never clean, none is modified. Every case of the
 * table runs through both and gives the same answer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { driftAcceptCommand, driftCheckCommand } from './drift.js';
import { rebuildStaticFiles } from '../../../paradigm-mcp/src/tools/reindex.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../paradigm-mcp/src/utils/aspect-graph.js';

interface Answer { status: string; startLine: number; endLine: number; autoHealed: boolean }

const ALPHA = 'const alpha = 1;\nconst alphaTwo = 2;\nconst alphaThree = 3;\n';
const OTHER = 'function unrelated() {\n  return null;\n}\n';
const lines = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `// ${tag} ${i + 1}`).join('\n') + '\n';

let outer: string;
let root: string;
let captured: string;

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const git = (...args: string[]) =>
  spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });
const commit = (msg: string) => {
  git('add', '-A');
  expect(git('commit', '-q', '-m', msg).status).toBe(0);
};
const reindex = () => rebuildStaticFiles(root, undefined, { machineHome: false });
const purpose = (range: string, file = 'src/a.ts') =>
  write('.purpose', `name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - ${file}:${range}\n`);
/** A committed project whose anchor (lines 10-12) has a baseline; `range` 0-0 is the whole file. */
async function project(range = '10-12'): Promise<void> {
  purpose(range);
  write('src/a.ts', lines(9, 'filler') + ALPHA);
  commit('base');
  await reindex();
}
const replaceByLink = (target: string) => {
  fs.rmSync(path.join(root, 'src', 'a.ts'));
  fs.symlinkSync(target, path.join(root, 'src', 'a.ts'));
};

const one = (r: Partial<Answer> & { status: string; startLine: number; endLine: number }): Answer =>
  ({ status: r.status, startLine: r.startLine, endLine: r.endLine, autoHealed: r.autoHealed === true });

const CHECKS: Record<string, () => Promise<Answer>> = {
  live: async () => {
    const db = await openAspectGraph(root);
    const results = checkDrift(db, root, undefined, true);
    closeAspectGraph(db, root);
    expect(results).toHaveLength(1);
    return one(results[0]);
  },
  cli: async () => {
    captured = '';
    await driftCheckCommand({ json: true, autoHeal: true });
    const { details } = JSON.parse(captured.slice(captured.indexOf('{'))) as { details: Answer[] };
    expect(details).toHaveLength(1);
    return one(details[0]);
  },
};

interface Case { name: string; run: (check: () => Promise<Answer>) => Promise<Answer>; expected: Answer; purposeSays?: string }

const CASES: Case[] = [
  {
    name: 'unchanged',
    run: async (check) => { await project(); return check(); },
    expected: { status: 'clean', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'spacing only, over several lines',
    run: async (check) => { await project(); write('src/a.ts', lines(9, 'filler') + ALPHA.replace('alpha = 1', 'alpha  =  1')); return check(); },
    expected: { status: 'cosmetic', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'shifted twice',
    run: async (check) => {
      await project();
      write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA);
      commit('one');
      expect(await check()).toEqual({ status: 'shifted', startLine: 15, endLine: 17, autoHealed: true });
      await reindex();
      write('src/a.ts', lines(3, 'more') + lines(5, 'above') + lines(9, 'filler') + ALPHA);
      commit('two');
      return check();
    },
    expected: { status: 'shifted', startLine: 18, endLine: 20, autoHealed: true },
    purposeSays: 'src/a.ts:18-20',
  },
  {
    name: 'shifted, not committed: no commit maps the lines and the text finds them',
    run: async (check) => { await project(); write('src/a.ts', ALPHA + lines(9, 'filler')); return check(); },
    expected: { status: 'shifted', startLine: 1, endLine: 3, autoHealed: true },
    purposeSays: 'src/a.ts:1-3',
  },
  {
    name: 'the text at two places, and git says which one is the anchor',
    run: async (check) => {
      write('src/a.ts', lines(9, 'filler') + ALPHA + lines(4, 'gap') + ALPHA);
      purpose('10-12');
      commit('base');
      await reindex();
      write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA + lines(4, 'gap') + ALPHA);
      commit('shift');
      return check();
    },
    expected: { status: 'shifted', startLine: 15, endLine: 17, autoHealed: true },
    purposeSays: 'src/a.ts:15-17',
  },
  {
    name: 'a stored commit that is out of step with the lines: the lines git names hold another text',
    run: async (check) => {
      const tail = lines(20, 'tail');
      purpose('10-12');
      write('src/a.ts', lines(9, 'filler') + ALPHA + tail);
      commit('base');
      const base = git('rev-parse', 'HEAD').stdout.trim();
      await reindex();
      write('src/a.ts', lines(5, 'above') + lines(9, 'filler') + ALPHA + tail);
      commit('one');
      expect(await check()).toMatchObject({ status: 'shifted', startLine: 15 });
      const db = await openAspectGraph(root);
      db.run('UPDATE anchors SET materialized_at_commit = ?', [base]); // as an index of an earlier version kept it
      closeAspectGraph(db, root);
      write('src/a.ts', lines(3, 'more') + lines(5, 'above') + lines(9, 'filler') + ALPHA + tail);
      commit('two');
      return check();
    },
    expected: { status: 'shifted', startLine: 18, endLine: 20, autoHealed: true },
    purposeSays: 'src/a.ts:18-20',
  },
  {
    name: 'accepted, then shifted',
    run: async (check) => {
      await project();
      const edited = ALPHA.replace('alpha = 1', 'alpha = 9');
      write('src/a.ts', lines(9, 'filler') + edited);
      await driftAcceptCommand('alpha', { root });
      commit('accept');
      await reindex();
      write('src/a.ts', lines(2, 'above') + lines(9, 'filler') + edited);
      commit('shift');
      return check();
    },
    expected: { status: 'shifted', startLine: 12, endLine: 14, autoHealed: true },
    purposeSays: 'src/a.ts:12-14',
  },
  {
    name: 'the text at two other places',
    run: async (check) => { await project(); write('src/a.ts', ALPHA + lines(4, 'gap') + ALPHA + OTHER + lines(9, 'filler')); commit('twice'); return check(); },
    expected: { status: 'ambiguous', startLine: 10, endLine: 12, autoHealed: false },
    purposeSays: 'src/a.ts:10-12',
  },
  {
    name: 'modified in place',
    run: async (check) => { await project(); write('src/a.ts', lines(9, 'filler') + ALPHA.replace('alphaTwo = 2', 'alphaTwo = 7')); commit('edit'); return check(); },
    expected: { status: 'modified', startLine: 10, endLine: 12, autoHealed: false },
    purposeSays: 'src/a.ts:10-12',
  },
  {
    name: 'one line of a long text modified in place: no other place, so not relocated',
    run: async (check) => {
      const long = Array.from({ length: 20 }, (_, i) => `export function step${i}(input: number): number { return input * ${i}; }`).join('\n') + '\n';
      write('src/a.ts', lines(9, 'filler') + long);
      purpose('10-29');
      commit('base');
      await reindex();
      const db = await openAspectGraph(root);
      db.run('UPDATE anchors SET original_content = ?', [long]); // an index that also keeps the text: the live check then looks for a similar one
      closeAspectGraph(db, root);
      write('src/a.ts', lines(9, 'filler') + long.replace('input * 7;', 'input * 70;'));
      commit('edit');
      return check();
    },
    expected: { status: 'modified', startLine: 10, endLine: 29, autoHealed: false },
    purposeSays: 'src/a.ts:10-29',
  },
  {
    name: 'the text is gone',
    run: async (check) => { await project(); write('src/a.ts', lines(9, 'filler') + OTHER); commit('gone'); return check(); },
    expected: { status: 'modified', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'the file is missing',
    run: async (check) => { await project(); fs.rmSync(path.join(root, 'src', 'a.ts')); return check(); },
    expected: { status: 'missing', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'a link to a file inside the project, shifted there',
    run: async (check) => {
      await project();
      write('real/a.ts', lines(2, 'above') + lines(9, 'filler') + ALPHA);
      replaceByLink(path.join(root, 'real', 'a.ts'));
      return check();
    },
    expected: { status: 'shifted', startLine: 12, endLine: 14, autoHealed: true },
  },
  {
    name: 'a link to a file outside the project is not judged',
    run: async (check) => {
      await project();
      fs.writeFileSync(path.join(outer, 'outside.ts'), lines(9, 'filler') + ALPHA);
      replaceByLink(path.join(outer, 'outside.ts'));
      return check();
    },
    expected: { status: 'unverified', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'a named pipe is not judged',
    run: async (check) => {
      await project();
      fs.rmSync(path.join(root, 'src', 'a.ts'));
      expect(spawnSync('mkfifo', [path.join(root, 'src', 'a.ts')]).status).toBe(0);
      return check();
    },
    expected: { status: 'unverified', startLine: 10, endLine: 12, autoHealed: false },
  },
  {
    name: 'an anchor written from the folder of its .purpose file',
    run: async (check) => {
      write('pkg/.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-3\n');
      write('pkg/src/a.ts', ALPHA);
      commit('base');
      await reindex();
      write('pkg/src/a.ts', lines(2, 'above') + ALPHA);
      commit('shift');
      return check();
    },
    expected: { status: 'shifted', startLine: 3, endLine: 5, autoHealed: true },
  },
  {
    name: 'the same anchor, when the data was built through the real path of a project reached by a link',
    run: async (check) => {
      write('pkg/.purpose', 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:1-3\n');
      write('pkg/src/a.ts', ALPHA);
      commit('base');
      await reindex();
      write('pkg/src/a.ts', lines(2, 'above') + ALPHA);
      commit('shift');
      const via = path.join(outer, 'via');
      fs.symlinkSync(root, via);
      root = via;
      return check();
    },
    expected: { status: 'shifted', startLine: 3, endLine: 5, autoHealed: true },
  },
  {
    name: 'a whole file, unchanged',
    run: async (check) => { await project('0-0'); return check(); },
    expected: { status: 'clean', startLine: 0, endLine: 0, autoHealed: false },
  },
  {
    name: 'a whole file with text added above is modified, never shifted',
    run: async (check) => { await project('0-0'); write('src/a.ts', lines(2, 'above') + lines(9, 'filler') + ALPHA); commit('edit'); return check(); },
    expected: { status: 'modified', startLine: 0, endLine: 0, autoHealed: false },
    purposeSays: 'src/a.ts:0-0',
  },
];

beforeEach(() => {
  outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drift-table-')));
  root = path.join(outer, 'proj');
  fs.mkdirSync(root);
  captured = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c: any) => { captured += String(c); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: any) => true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { captured += a.join(' ') + '\n'; });
  vi.spyOn(process, 'cwd').mockImplementation(() => root);
  git('init', '-q');
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(outer, { recursive: true, force: true });
});

describe.each(Object.keys(CHECKS))('the %s check finds a baseline again by the one rule', (checker) => {
  it.each(CASES)('$name', async ({ run, expected, purposeSays }) => {
    expect(await run(CHECKS[checker])).toEqual(expected);
    if (purposeSays) expect(fs.readFileSync(path.join(root, '.purpose'), 'utf8')).toContain(purposeSays);
  }, 20_000);
});

describe('the ordinary drift output counts what is not clean', () => {
  it('an ambiguous anchor is drift, and one that could not be judged keeps the project from being called clean', async () => {
    await project();
    write('src/a.ts', ALPHA + lines(4, 'gap') + ALPHA + OTHER + lines(9, 'filler'));
    captured = '';
    await driftCheckCommand({ json: true, autoHeal: true });
    expect(JSON.parse(captured)).toMatchObject({ driftedCount: 1, cleanCount: 0 });
    fs.rmSync(path.join(root, 'src', 'a.ts'));
    fs.mkdirSync(path.join(root, 'src', 'a.ts'));
    captured = '';
    await driftCheckCommand({ autoHeal: true });
    expect(captured).toContain('Not judged: 1');
    expect(captured).not.toContain('All anchors are clean');
  });
});
