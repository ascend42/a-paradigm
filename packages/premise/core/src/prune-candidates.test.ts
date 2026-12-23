// @keeps pins which test files may be listed for a person to judge, and that a file that is the only check on anything never is
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  derivePruneCandidates,
  isAllSkipped,
  readTestSignal,
  scanTestSignals,
  symbolOfObligationKey,
  TEST_SIGNAL_MAX_FILE_BYTES,
  type PruneInput,
  type TestFileSignal,
} from './prune-candidates.js';
import type { CheckFileEntry } from './check-tags.js';

const sig = (over: Partial<TestFileSignal> = {}): TestFileSignal => ({ tests: 2, skipped: 0, only: 0, describes: 1, skippedDescribes: 0, ...over });
const entry = (covers: string[], over: Partial<CheckFileEntry> = {}): CheckFileEntry => ({ covers, granularity: 'file', ...over });

function input(over: Omit<Partial<PruneInput>, 'signals'> & { signals?: Record<string, TestFileSignal> }): PruneInput {
  const { signals, ...rest } = over;
  const testFiles = rest.testFiles ?? [];
  return {
    testFiles,
    byFile: {},
    believed: new Set(),
    signals: { files: signals ?? Object.fromEntries(testFiles.map((f) => [f, sig()])), notScanned: [] },
    named: new Set(),
    imports: {},
    componentsOf: () => [],
    isSource: (f) => f.startsWith('src/'),
    ...rest,
  };
}

describe('readTestSignal', () => {
  const cases: Array<[string, string, Partial<TestFileSignal>]> = [
    ['plain tests', "describe('a', () => {\n  it('x', () => {});\n  test('y', () => {});\n});", { tests: 2, describes: 1 }],
    ['a skipped test and a todo', "it.skip('x', () => {});\nit.todo('later');\nit('y', () => {});", { tests: 3, skipped: 2, describes: 0 }],
    ['xit and xdescribe', "xdescribe('a', () => {\n  xit('x', () => {});\n});", { tests: 1, skipped: 1, describes: 1, skippedDescribes: 1 }],
    ['only', "it.only('x', () => {});\ndescribe.only('d', () => {});", { tests: 1, only: 2, describes: 1 }],
    ['each and concurrent count once', "it.each([1, 2])('n %s', () => {});\nit.concurrent('c', () => {});\ntest.skip.each([1])('s', () => {});", { tests: 3, skipped: 1, describes: 0 }],
    ['a conditional skip is not a skip', "it.skipIf(process.platform === 'win32')('x', () => {});\nit.runIf(true)('y', () => {});", { tests: 2, skipped: 0, describes: 0 }],
    ['a call in the middle of a line is not a site', "const it2 = 1; foo.it('x'); // it('y')\nexpect(test('a')).toBe(1);", { tests: 0, describes: 0 }],
    ['no test at all', 'export const helper = () => 1;\n', { tests: 0, describes: 0 }],
  ];
  it.each(cases)('%s', (_name, text, want) => {
    expect(readTestSignal(text)).toEqual({ tests: 0, skipped: 0, only: 0, describes: 0, skippedDescribes: 0, ...want });
  });

  it('is linear on a hostile line and never throws', () => {
    const started = Date.now();
    const long = `${'it'.repeat(200_000)}(`;
    expect(readTestSignal(`${long}\n${' '.repeat(500_000)}it('x')\n\u0000\u202e it('y')`).tests).toBe(0);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('says every test is skipped by its own word or by every describe', () => {
    expect(isAllSkipped(sig({ tests: 2, skipped: 2 }))).toBe(true);
    expect(isAllSkipped(sig({ tests: 2, skipped: 1 }))).toBe(false);
    expect(isAllSkipped(sig({ tests: 2, skipped: 0, describes: 1, skippedDescribes: 1 }))).toBe(true);
    expect(isAllSkipped(sig({ tests: 2, skipped: 0, describes: 2, skippedDescribes: 1 }))).toBe(false);
    expect(isAllSkipped(sig({ tests: 0, skipped: 0, describes: 0 }))).toBe(false);
  });
});

describe('scanTestSignals', () => {
  let root: string;
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prune-')));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reads JS and TS files, and lists what it does not read', () => {
    fs.writeFileSync(path.join(root, 'a.test.ts'), "it('x', () => {});\n");
    fs.writeFileSync(path.join(root, 'test_b.py'), 'def test_b():\n    pass\n');
    fs.writeFileSync(path.join(root, 'big.test.ts'), 'x'.repeat(TEST_SIGNAL_MAX_FILE_BYTES + 1));
    fs.writeFileSync(path.join(root, 'outside-target.ts'), "it('secret', () => {});\n");
    fs.symlinkSync(path.join(root, 'outside-target.ts'), path.join(root, 'link.test.ts'));
    const scan = scanTestSignals(root, ['a.test.ts', 'test_b.py', 'big.test.ts', 'link.test.ts', 'missing.test.ts', '../escape.test.ts', '/abs.test.ts', 'a\\b.test.ts', 'noext']);
    expect(Object.keys(scan.files)).toEqual(['a.test.ts']);
    expect(scan.files['a.test.ts'].tests).toBe(1);
    expect(scan.notScanned.sort()).toEqual(['../escape.test.ts', '/abs.test.ts', 'a\\b.test.ts', 'big.test.ts', 'link.test.ts', 'missing.test.ts', 'noext', 'test_b.py']);
  });
});

describe('derivePruneCandidates', () => {
  it('splits an obligation key at its symbol', () => {
    expect(symbolOfObligationKey('#cart:round-trip')).toBe('#cart');
    expect(symbolOfObligationKey('$pay:late via http:POST /api/pay:x')).toBe('$pay');
    expect(symbolOfObligationKey('nocolon')).toBe('nocolon');
  });

  it('lists an untagged file only when every source file it imports has an owner with a tagged check', () => {
    const got = derivePruneCandidates(input({
      testFiles: ['t/guarded.test.ts', 't/only-check.test.ts', 't/mixed.test.ts', 't/process.test.ts', 't/unknown.test.ts', 't/tagged.test.ts'],
      byFile: { 't/tagged.test.ts': entry(['#cart:round-trip']) },
      imports: {
        't/guarded.test.ts': ['src/cart.ts', 'node_modules/x/index.js'],
        't/only-check.test.ts': ['src/orders.ts'],
        't/mixed.test.ts': ['src/cart.ts', 'src/orders.ts'],
        't/process.test.ts': ['t/helper.ts'],
      },
      componentsOf: (f) => (f === 'src/cart.ts' ? ['#cart'] : f === 'src/orders.ts' ? ['#orders'] : []),
    }));
    expect(got.candidates.map((c) => [c.file, c.reason, c.signal, c.symbols, c.lost])).toEqual([['t/guarded.test.ts', 'untagged', false, ['#cart'], []]]);
    expect(got.untagged).toBe(5);
    expect(got.held).toEqual({ named: 0, onlyCheck: 2, noImports: 1, importsNotKnown: 1, helper: 0, partlyTagged: 0 });
    expect(got.byReason).toEqual({ untagged: 1, duplicate: 0, 'already-verified': 0, 'all-skipped': 0, 'no-tests': 0 });
    expect(got.total).toBe(1);
  });

  it('lists no untagged file when there is no import scan, and says how many it could not judge', () => {
    const got = derivePruneCandidates(input({ testFiles: ['t/a.test.ts', 't/b.test.ts'], imports: null }));
    expect(got.candidates).toEqual([]);
    expect(got.held.importsNotKnown).toBe(2);
  });

  it('never lists a file something names, whatever else is true of it', () => {
    const got = derivePruneCandidates(input({
      testFiles: ['t/a.test.ts', 't/skipped.test.ts'],
      byFile: { 't/z.test.ts': entry(['#cart:round-trip']) },
      named: new Set(['t/a.test.ts', 't/skipped.test.ts']),
      signals: { 't/a.test.ts': sig(), 't/skipped.test.ts': sig({ skipped: 2 }) },
      imports: { 't/a.test.ts': ['src/cart.ts'] },
      componentsOf: () => ['#cart'],
    }));
    expect(got.candidates).toEqual([]);
    expect(got.held.named).toBe(2);
  });

  it('keeps one of two files tagged the same way, and never both', () => {
    const got = derivePruneCandidates(input({
      testFiles: ['t/a.test.ts', 't/b.test.ts', 't/c.test.ts'],
      byFile: {
        't/a.test.ts': entry(['#cart:round-trip'], { seen: { '#cart:round-trip': 'record' } }),
        't/b.test.ts': entry(['#cart:round-trip'], { seen: { '#cart:round-trip': 'record' } }),
        't/c.test.ts': entry(['#cart:round-trip'], { seen: { '#cart:round-trip': 'output' } }),
      },
    }));
    // a is listed against b; b then has no twin left that is off the list; c observes it somewhere else.
    expect(got.candidates.map((c) => [c.file, c.reason, c.twins])).toEqual([['t/a.test.ts', 'duplicate', ['t/b.test.ts']]]);
    expect(got.candidates[0].why).toContain("Which of them stays is a person's choice");
  });

  it('does not call a check behind the handler a duplicate of one through the real entry, unless the real one verifies', () => {
    const key = '$pay:late via http:POST /pay';
    const files = {
      't/handler.test.ts': entry([key], { behind: [key] }),
      't/real.test.ts': entry([key]),
    };
    const assumed = derivePruneCandidates(input({ testFiles: Object.keys(files), byFile: files }));
    expect(assumed.candidates).toEqual([]);
    const believed = derivePruneCandidates(input({ testFiles: Object.keys(files), byFile: files, believed: new Set([key]) }));
    expect(believed.candidates.map((c) => [c.file, c.reason, c.twins])).toEqual([['t/handler.test.ts', 'already-verified', ['t/real.test.ts']]]);
  });

  it('holds back a tagged file with one obligation nothing else is tagged to, and a file with @keeps', () => {
    const got = derivePruneCandidates(input({
      testFiles: ['t/a.test.ts', 't/b.test.ts', 't/k.test.ts'],
      byFile: {
        't/a.test.ts': entry(['#cart:round-trip', '^owner:refused']),
        't/b.test.ts': entry(['#cart:round-trip']),
        't/k.test.ts': entry(['#cart:round-trip'], { keeps: 'guards the rounding table' }),
      },
    }));
    // a is the only check on ^owner:refused; b duplicates a and k; k says why it stays.
    expect(got.candidates.map((c) => c.file)).toEqual(['t/b.test.ts']);
  });

  it('holds back a file whose tags repeat another file but cover only some of its tests', () => {
    const key = '#cart:round-trip';
    const byFile = {
      't/a.test.ts': entry([key], { granularity: 'test', tests: { [key]: ['stores the cart'] } }),
      't/b.test.ts': entry([key], { granularity: 'test', tests: { [key]: ['stores the cart'] } }),
      't/z.test.ts': entry([key]),
    };
    const got = derivePruneCandidates(input({
      testFiles: Object.keys(byFile),
      byFile,
      // a has nine tests and one tag; b has one test and it is the tagged one
      signals: { 't/a.test.ts': sig({ tests: 9 }), 't/b.test.ts': sig({ tests: 1 }), 't/z.test.ts': sig() },
    }));
    // a is held and stays the tagged check; b and the file-level z are listed against it.
    expect(got.candidates.map((c) => [c.file, c.reason, c.twins])).toEqual([
      ['t/b.test.ts', 'duplicate', ['t/a.test.ts', 't/z.test.ts']],
      ['t/z.test.ts', 'duplicate', ['t/a.test.ts']],
    ]);
    expect(got.held.partlyTagged).toBe(1);
  });

  it('removing every listed file leaves each tagged obligation with a tagged file', () => {
    const keys = ['#a:round-trip', '#b:round-trip', '^g:allowed', '^g:refused'];
    const byFile: Record<string, CheckFileEntry> = {};
    for (let i = 0; i < 12; i++) byFile[`t/f${String(i).padStart(2, '0')}.test.ts`] = entry(keys.filter((_, k) => (i + k) % 3 !== 0));
    const got = derivePruneCandidates(input({ testFiles: Object.keys(byFile), byFile }));
    const listed = new Set(got.candidates.map((c) => c.file));
    expect(listed.size).toBeGreaterThan(0);
    for (const key of keys) {
      const left = Object.keys(byFile).filter((f) => !listed.has(f) && byFile[f].covers.includes(key));
      expect(left.length, key).toBeGreaterThan(0);
    }
  });

  it('labels the two signals as signals', () => {
    const got = derivePruneCandidates(input({
      testFiles: ['t/all-skipped.test.ts', 't/empty.test.ts', 't/helper.ts', 't/tagged-skipped.test.ts', 't/only.test.ts'],
      byFile: { 't/tagged-skipped.test.ts': entry(['#cart:round-trip']) },
      signals: {
        't/all-skipped.test.ts': sig({ skipped: 2 }),
        't/empty.test.ts': sig({ tests: 0, describes: 0 }),
        't/helper.ts': sig({ tests: 0, describes: 0 }),
        't/tagged-skipped.test.ts': sig({ skipped: 2 }),
        't/only.test.ts': sig({ only: 1 }),
      },
      imports: { 't/only.test.ts': ['t/helper.ts'] },
    }));
    expect(got.candidates.map((c) => [c.file, c.reason, c.signal])).toEqual([
      ['t/all-skipped.test.ts', 'all-skipped', true],
      ['t/empty.test.ts', 'no-tests', true],
    ]);
    for (const c of got.candidates) expect(c.why).toContain('a signal from the text, not a verdict');
    expect(got.held.helper).toBe(1);
    expect(got.taggedButSkipped).toEqual(['t/tagged-skipped.test.ts']);
    expect(got.only).toEqual(['t/only.test.ts']);
  });

  it('words every candidate as a file for a person to judge', () => {
    const key = '#cart:round-trip';
    const got = derivePruneCandidates(input({
      testFiles: ['t/a.test.ts', 't/b.test.ts', 't/s.test.ts', 't/u.test.ts'],
      byFile: { 't/a.test.ts': entry([key]), 't/b.test.ts': entry([key]) },
      signals: { 't/a.test.ts': sig(), 't/b.test.ts': sig(), 't/s.test.ts': sig({ skipped: 2 }), 't/u.test.ts': sig() },
      imports: { 't/u.test.ts': ['src/cart.ts'] },
      componentsOf: () => ['#cart'],
    }));
    expect(got.candidates).toHaveLength(3);
    for (const c of got.candidates) {
      expect(c.why.startsWith('Candidate for a person to judge')).toBe(true);
      expect(c.why).not.toMatch(/\bsafe\b|\bdelete\b|\bremove\b|covered|complete/i);
      expect(c.lost).toEqual([]);
    }
  });
});
