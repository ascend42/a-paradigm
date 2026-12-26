// @covers #loop-cli:checker-corrections
/**
 * A check that judged and failed (exit 1) says the first problems as `reason`: plain lines, at most 600 characters, paths
 * relative to the project. A check that passed, or that could not judge (exit 2), has none.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { loopBuiltinCommand, runLoopBuiltin, type LoopBuiltinResult } from './index.js';
import { failureReason, REASON_MAX } from './reason.js';
import { rebuildStaticFiles } from '../../../../paradigm-mcp/src/tools/reindex.js';

let root: string;
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const git = (...args: string[]) =>
  expect(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: root }).status).toBe(0);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-reason-'));
  process.exitCode = 0;
  vi.spyOn(process.stdout, 'write').mockImplementation((_c: any) => true);
  vi.spyOn(process.stderr, 'write').mockImplementation((_c: any) => true);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

/** Each builtin that can fail: a project with `n` problems, and what the reason says of the first one. */
const FAILING: Array<{ name: string; make: (n: number) => Promise<void> | void; line: (i: number) => string }> = [
  {
    name: 'paradigm.flow-check',
    make: (n) => write('.purpose', `name: t\ncomponents:\n  a:\n    description: a\nflows:\n${upTo(n).map((i) => `  f${i}:\n    description: f\n    steps:\n      - component: "^g${i}"\n        action: ask\n`).join('')}`),
    line: (i) => `$f${i}: ^g${i} is a gate portal.yaml does not have`,
  },
  {
    name: 'paradigm.purpose-validate',
    make: (n) => { for (const i of upTo(n)) write(`p${i}/.purpose`, `name: t\naspects:\n  ~s${i}:\n    description: d\n`); },
    line: (i) => `p${i}/.purpose: Aspect "s${i}" is missing required anchors`,
  },
  {
    name: 'paradigm.drift',
    make: async (n) => {
      write('.purpose', `name: t\naspects:\n  ~a:\n    description: a\n    anchors:\n${upTo(n).map((i) => `      - src/f${i}.ts:1-2\n`).join('')}`);
      for (const i of upTo(n)) write(`src/f${i}.ts`, `const a = ${i};\nconst b = 2;\n`);
      await rebuildStaticFiles(root, undefined, { machineHome: false });
      for (const i of upTo(n)) write(`src/f${i}.ts`, `const secret = ${i};\nconst b = 2;\n`);
    },
    line: (i) => `~a src/f${i}.ts:1-2: its text changed since it was recorded`,
  },
  {
    name: 'paradigm.reindex',
    make: (n) => write('.purpose', `name: t\ncomponents:\n${upTo(n).map((i) => `  c${i}:\n    description: c\n    anchors:\n      - src/gone${i}.ts:1-2\n`).join('')}`),
    line: (i) => `#c${i}: its anchor src/gone${i}.ts:1-2 names a file that is missing`,
  },
  {
    name: 'git.clean',
    make: (n) => { git('init', '-q'); for (const i of upTo(n)) write(`new${i}.txt`, 'x\n'); },
    line: (i) => `new${i}.txt: git does not track it`,
  },
];

describe.each(FAILING)('$name', ({ name, make, line }) => {
  it('one problem is one line', async () => {
    await make(1);
    const r = await runLoopBuiltin(name, root);
    expect(r).toMatchObject({ ok: false, failed: 1 });
    expect(r.error).toBeUndefined();
    expect(r.reason).toBe(line(1));
  });

  it('of many problems the first three are named, then how many more there are', async () => {
    await make(6);
    const r = await runLoopBuiltin(name, root);
    expect(r).toMatchObject({ ok: false, failed: 6 });
    expect(r.reason).toBe([line(1), line(2), line(3), 'and 3 more problems'].join('\n'));
  });

  it('the command prints it in the JSON, and exits 1', async () => {
    await make(1);
    const out: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((c: any) => { out.push(String(c)); return true; });
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out.push(a.join(' ')); });
    await loopBuiltinCommand(name, { json: true, root });
    expect(process.exitCode).toBe(1);
    expect((JSON.parse(out.join('')) as LoopBuiltinResult).reason).toBe(line(1));
  });
});

describe('what the reason says of other problems', () => {
  it('drift: a file that is gone; a whole-file anchor has no line range', async () => {
    write('.purpose', 'name: t\naspects:\n  ~a:\n    description: a\n    anchors:\n      - src/gone.ts:1-2\n      - src/all.ts:0-0\n');
    write('src/gone.ts', 'const a = 1;\nconst b = 2;\n');
    write('src/all.ts', 'const c = 3;\n');
    await rebuildStaticFiles(root, undefined, { machineHome: false });
    fs.rmSync(path.join(root, 'src/gone.ts'));
    write('src/all.ts', 'const c = 4;\n');
    const lines = (await runLoopBuiltin('paradigm.drift', root)).reason?.split('\n').sort();
    expect(lines).toEqual(['~a src/all.ts: its text changed since it was recorded', '~a src/gone.ts:1-2: the file is missing']);
  });

  it('purpose-validate: a file that does not parse is named with the reason, beside only the errors of the others', async () => {
    write('.purpose', 'components: [x\n');
    write('sub/.purpose', 'name: t\ncomponents:\n  a:\n    description: a\n    traps:\n      - Do not: it is a warning\n');
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r).toMatchObject({ failed: 1, passed: 1 });
    expect(r.reason).toMatch(/^\.purpose: .*YAML/);
    expect(r.reason).not.toContain('\n');
  });

  it('purpose-validate: every error of one file is a problem, and its warnings are not', async () => {
    write('.purpose', 'name: t\ncontext:\n  - Note: a warning\ncomponents:\n  a:\n    description: a\naspects:\n  ~s:\n    description: d\n  ~u:\n    description: d\n');
    const r = await runLoopBuiltin('paradigm.purpose-validate', root);
    expect(r).toMatchObject({ failed: 1 });
    expect(r.reason).toBe('.purpose: Aspect "s" is missing required anchors\n.purpose: Aspect "u" is missing required anchors');
  });

  it('reindex: as many problems as it counts, from every source, each with a relative path', async () => {
    write('.purpose', 'name: t\ncomponents:\n  a:\n    description: a\n    parent: "#nobody"\n    anchors: [src/x.ts:1-9]\n');
    write('src/x.ts', 'one line\n');
    write('sub/.purpose', 'components: [x\n');
    const r = await runLoopBuiltin('paradigm.reindex', root);
    const more = /and (\d+) more problem/.exec(r.reason ?? '');
    expect((r.reason?.split('\n').filter((l) => !/^and \d+ more/.test(l)).length ?? 0) + Number(more?.[1] ?? 0)).toBe(r.failed);
    expect(r.failed).toBeGreaterThan(2);
    expect(r.reason).toMatch(/^sub\/\.purpose: .*YAML/);
    expect(r.reason).not.toContain(root);
    expect(r.reason).not.toContain(fs.realpathSync(root));
  });
});

describe('no reason where nothing was judged to fail', () => {
  it('a check that passes has none', async () => {
    write('.purpose', 'name: t\ncomponents:\n  a:\n    description: a\nflows:\n  f:\n    description: f\n    steps:\n      - component: "#a"\n        action: go\n');
    for (const [name, args] of [['paradigm.flow-check', {}], ['paradigm.purpose-validate', {}], ['paradigm.reindex', {}], ['paradigm.flow-affected', { symbol: '#a' }], ['paradigm.ripple', { symbol: '#a' }]] as const) {
      const r = await runLoopBuiltin(name, root, args);
      expect(r, name).toMatchObject({ ok: true });
      expect(r, name).not.toHaveProperty('reason');
    }
  });

  it('a check that could not judge has an error and no reason', async () => {
    for (const name of ['paradigm.flow-check', 'paradigm.flow-affected', 'paradigm.ripple', 'paradigm.purpose-validate', 'paradigm.drift', 'paradigm.reindex', 'git.clean']) {
      const r = await runLoopBuiltin(name, root);
      expect(r.error, name).toEqual(expect.any(String));
      expect(r, name).not.toHaveProperty('reason');
    }
  });
});

describe('failureReason', () => {
  const at = path.join(path.sep, 'w', 'proj');

  it('is plain: no terminal sequence, control or direction character, one line for one problem', () => {
    const said = failureReason([`${path.join(at, 'a.ts')}: \u001b[31mred\u001b[0m \u001b]8;;http://x\u0007link\u001b]8;;\u0007\tx\r\ny\u0000z\u202e\u2028\u200bend\u009b1m!`], at);
    expect(said).toBe('a.ts: red link x y z end!');
  });

  it('is at most 600 characters, still names three problems and the rest, and cuts no character in half', () => {
    const said = failureReason(upTo(9).map((i) => `f${i}: ${'\u{1F600}x'.repeat(400)}`), at);
    expect(said.length).toBeLessThanOrEqual(REASON_MAX);
    expect(said.split('\n').map((l) => l.slice(0, 3))).toEqual(['f1:', 'f2:', 'f3:', 'and']);
    expect(said).toMatch(/\.\.\.\nand 6 more problems$/);
    expect(said).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(failureReason(['x'.repeat(2000)], at)).toHaveLength(REASON_MAX);
  });

  it('a short line leaves its room to the longer ones, and one more is said as one', () => {
    const said = failureReason(['a', 'b', 'c'.repeat(500), 'd'], at);
    expect(said).toBe(`a\nb\n${'c'.repeat(500)}\nand 1 more problem`);
  });
});
