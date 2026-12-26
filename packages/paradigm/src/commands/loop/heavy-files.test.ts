// @covers #loop-cli:project-files-bounded
/**
 * A project the checker does not know cannot keep a check busy: a file whose aliases stand for more than a program can walk,
 * or a file too long to look through for a moved anchor, is "could not judge" (exit 2), in seconds. And purpose-validate names
 * what is not the shape of the schema in a .purpose file.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SCHEMA_PROBLEMS_FAIL } from '@a-company/purpose-core';
import { runLoopBuiltin } from './index.js';
import { driftCheckCommand } from '../drift.js';
import { openAspectGraph, closeAspectGraph, checkDrift } from '../../../../paradigm-mcp/src/utils/aspect-graph.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';

let root: string;
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const PURPOSE = 'name: t\ndescription: t\ncomponents:\n  a:\n    description: a\nflows:\n  go:\n    description: g\n    steps:\n      - component: "#a"\n        action: go\n';
/** A list that doubles 60 times by its aliases, as the value of `key`. */
const doubling = (indent: string) =>
  `${indent}l0: &l0 [x, x]\n${Array.from({ length: 60 }, (_, i) => `${indent}l${i + 1}: &l${i + 1} [*l${i}, *l${i}]\n`).join('')}`;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'heavy-files-')));
  write('.purpose', PURPOSE);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a YAML file that is small on disk and endless written out', () => {
  it('a .purpose file fails purpose-validate, and the other checks could not judge the project', async () => {
    write('.purpose', PURPOSE.replace('    description: a\n', `    description: a\n    properties:\n${doubling('      ')}`));
    const began = performance.now();
    const validated = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(validated).toMatchObject({ ok: false, failed: 1 });
    expect(JSON.stringify(validated.result)).toContain('aliases');
    for (const name of ['paradigm.flow-check', 'paradigm.drift', 'paradigm.ripple']) {
      expect((await runLoopBuiltin(name, root, { symbol: '#a' })).error, name).toContain('.purpose does not parse');
    }
    expect(performance.now() - began).toBeLessThan(15_000);
  }, 30_000);

  it.each([
    ['portal.yaml', `version: "1"\ngates:\n  owner:\n    description: d\n    locks:\n${doubling('      ')}`, 'paradigm.flow-check'],
    ['.paradigm/flows.yaml', `flows:\n  $x:\n    steps:\n      - type: action\n        symbol: "#a"\n${doubling('        ')}`, 'paradigm.flow-check'],
    ['.paradigm/config.yaml', `version: "1"\n${doubling('')}`, 'paradigm.purpose-validate'],
  ])('%s: could not judge', async (rel, text, check) => {
    write(rel, text);
    const r = await runLoopBuiltin(check, root);
    expect(r.ok).toBe(false);
    expect(r.error).toContain(`${rel} is too large once its aliases`);
  }, 30_000);
});

describe('a long text of markers that are never closed', () => {
  it('is read once, and a closed marker before them is still named', async () => {
    write('.purpose', PURPOSE.replace('description: a\n', `description: ${JSON.stringify(`[NEEDS CLARIFICATION: which unit?] ${'[NEEDS CLARIFICATION: '.repeat(40_000)}`)}\n`));
    const began = performance.now();
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(performance.now() - began).toBeLessThan(5_000);
    expect(r).toMatchObject({ ok: true, passed: 1 });
    expect(JSON.stringify(r.result)).toContain('Clarification needed: [NEEDS CLARIFICATION: which unit?]');
  }, 60_000);
});

describe('an anchor whose text would take too long to look for', () => {
  /** 400,000 short lines and an anchor of half of them, whose text then changed: hashing every window takes hours. */
  async function longFile(): Promise<void> {
    const lines = Array.from({ length: 400_000 }, (_, i) => `a = ${i}`);
    write('.purpose', `${PURPOSE}aspects:\n  ~long:\n    description: d\n    anchors:\n      - src/a.txt:1-200000\n`);
    write('src/a.txt', lines.join('\n'));
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    lines[0] = 'changed';
    write('src/a.txt', lines.join('\n'));
  }

  it('is not judged: exit 2 in the checker, unverified in the live check and in paradigm drift check, never clean', async () => {
    await longFile();
    const began = performance.now();
    const r = await runLoopBuiltin('paradigm.drift', root);
    expect(r).toMatchObject({ ok: false, passed: 0 });
    expect(r.error).toContain('src/a.txt:1-200000 holds another text');
    expect(r.error).toContain('would take too long');

    const db = await openAspectGraph(root);
    const live = checkDrift(db, root, undefined, true);
    closeAspectGraph(db, root);
    expect(live).toMatchObject([{ status: 'unverified', unverified: 'search-too-long', drifted: false }]);

    let out = '';
    vi.spyOn(process, 'cwd').mockImplementation(() => root);
    vi.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => { out += String(c); return true; });
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out += `${a.join(' ')}\n`; });
    await driftCheckCommand({ json: true, autoHeal: true });
    expect(JSON.parse(out)).toMatchObject({ driftedCount: 0, cleanCount: 0, unverifiedCount: 1, details: [{ status: 'unverified' }] });
    expect(performance.now() - began).toBeLessThan(30_000);
  }, 60_000);

  it('a long file is read once for the anchors in it, not once for each', async () => {
    write('src/a.txt', Array.from({ length: 300_000 }, (_, i) => `line ${i}`).join('\n'));
    /** How long the drift check of `n` anchors in that file takes. */
    const timed = async (n: number): Promise<number> => {
      const anchors = Array.from({ length: n }, (_, i) => `      - src/a.txt:${i * 3 + 1}-${i * 3 + 2}\n`).join('');
      write('.purpose', `${PURPOSE}aspects:\n  ~many:\n    description: d\n    anchors:\n${anchors}`);
      await rebuildStaticFiles(root, undefined, { machineHome: false });
      const db = await openAspectGraph(root);
      const began = performance.now();
      const results = checkDrift(db, root, undefined, false);
      const took = performance.now() - began;
      closeAspectGraph(db);
      expect(results.map((r) => r.status)).toEqual(Array(n).fill('clean'));
      return took;
    };
    const few = await timed(2);
    expect(await timed(100)).toBeLessThan(20 * few);
  }, 60_000);
});

// SCHEMA_PROBLEMS_FAIL (purpose-core) decides: Paradigm 9 warns, the next major version fails the file
describe('purpose-validate names what is not the shape of the schema', () => {
  it('with the entry, the field and the item; it counts as the constant says', async () => {
    write('good/.purpose', 'name: g\ncomponents:\n  b:\n    description: b\n');
    write('.purpose', PURPOSE.replace('    description: a\n', '    description: a\n    tests:\n      - fine\n      - Do not pass X: it does Y\n'));
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r).toMatchObject(SCHEMA_PROBLEMS_FAIL ? { ok: false, passed: 1, failed: 1 } : { ok: true, passed: 2, failed: 0 });
    const { results } = r.result as { results: Array<{ file: string; valid: boolean; issues: unknown[] }> };
    expect(results.find((f) => f.file === path.join(root, '.purpose'))).toMatchObject({
      valid: !SCHEMA_PROBLEMS_FAIL,
      issues: [{ type: SCHEMA_PROBLEMS_FAIL ? 'error' : 'warning', path: 'components.a.tests.1', message: expect.stringMatching(/components "a", field tests, item 2: .*Put quotes around a text that contains a colon/) }],
    });
  });

  it('a trap a reader would skip is named too', async () => {
    write('.purpose', PURPOSE.replace('    description: a\n', '    description: a\n    traps:\n      - Do not pass X: it does Y\n'));
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r.ok).toBe(!SCHEMA_PROBLEMS_FAIL);
    expect(JSON.stringify(r.result)).toContain('field traps, item 1');
  });
});
