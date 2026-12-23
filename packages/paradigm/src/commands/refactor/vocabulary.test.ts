// @keeps pins the word grammar of paradigm refactor: order-free scope and depth words, and what is refused
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DEPTH_WORDS, OTHER_WORDS, RESERVED_WORDS, SCOPE_WORDS, parseRefactorWords, vocabularyHelp, type RefactorFlags } from './vocabulary.js';

let root = '';
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-words-')));
  fs.mkdirSync(path.join(root, 'packages/x'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Tests'));
  fs.writeFileSync(path.join(root, 'packages/x/a.ts'), '');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('parseRefactorWords', () => {
  const ok: Array<[string, unknown[], RefactorFlags, object]> = [
    ['no word is the project at the default depth', [], {}, { scope: { kind: 'project' }, depth: 'default' }],
    ['a scope then a depth', ['tests', 'quick'], {}, { scope: { kind: 'tests' }, depth: 'quick' }],
    ['a depth then a scope', ['deep', 'tests'], {}, { scope: { kind: 'tests' }, depth: 'deep' }],
    ['a depth flag', ['tests'], { deep: true }, { scope: { kind: 'tests' }, depth: 'deep' }],
    ['--plan is quick', ['ledger'], { plan: true }, { scope: { kind: 'ledger' }, depth: 'quick' }],
    ['--quick with the word quick', ['quick'], { quick: true }, { scope: { kind: 'project' }, depth: 'quick' }],
    ['the word default', ['default', 'docs'], {}, { scope: { kind: 'docs' }, depth: 'default' }],
    ['case does not matter', ['AGENTS', 'Quick'], {}, { scope: { kind: 'agents' }, depth: 'quick' }],
    ['home is a scope word', ['home'], {}, { scope: { kind: 'home' }, depth: 'default' }],
    ['a path', ['packages/x', 'quick'], {}, { scope: { kind: 'path', path: 'packages/x' }, depth: 'quick' }],
    ['a file path', ['quick', 'packages/x/a.ts'], {}, { scope: { kind: 'path', path: 'packages/x/a.ts' }, depth: 'quick' }],
    ['a folder whose name is a scope word in another case is the folder', ['Tests', 'quick'], {}, { scope: { kind: 'path', path: 'Tests' }, depth: 'quick' }],
    ['a component', ['#cart', 'quick'], {}, { scope: { kind: 'symbol', symbol: '#cart' }, depth: 'quick' }],
    ['a flow', ['$checkout'], {}, { scope: { kind: 'symbol', symbol: '$checkout' }, depth: 'default' }],
    ['status alone', ['status'], {}, { other: 'status' }],
  ];
  it.each(ok)('%s', (_name, words, flags, want) => {
    expect(parseRefactorWords(words, flags, root)).toEqual({ ok: true, ...want });
  });

  const bad: Array<[string, unknown[], RefactorFlags, RegExp]> = [
    ['two scopes', ['tests', 'ledger'], {}, /Two scopes were given \(tests and ledger\)/],
    ['a scope word and a path', ['tests', 'packages/x'], {}, /Two scopes/],
    ['two depths', ['quick', 'deep'], {}, /Two depths were given \(quick and deep\)/],
    ['a depth word against a flag', ['quick'], { deep: true }, /Two depths/],
    ['a word nobody knows', ['everything'], {}, /`everything` is not a scope word/],
    ['a path that is not there', ['packages/y'], {}, /is not a scope word/],
    ['a path above the root', ['..'], {}, /is not a scope word/],
    ['an absolute path elsewhere', ['/etc'], {}, /is not a scope word/],
    ['a reserved word', ['security'], {}, /`security` is a reserved word/],
    ['a prefix with no name', ['#'], {}, /is not a symbol name/],
    ['a symbol with a space', ['#a b'], {}, /is not a symbol name/],
    ['status with a scope', ['status', 'tests'], {}, /`status` takes no scope or depth word/],
    ['two other words', ['status', 'continue'], {}, /not two/],
    ['an empty word', [''], {}, /empty, too long/],
    ['a word that is not a string', [42], {}, /empty, too long/],
    ['a word over the length cap', ['x'.repeat(401)], {}, /empty, too long/],
    ['a zero-width character', ['te\u200bsts'], {}, /cannot be seen/],
    ['a bidi override', ['\u202etests'], {}, /cannot be seen/],
    ['a newline', ['tests\nquick'], {}, /cannot be seen/],
  ];
  it.each(bad)('refuses %s with one plain line', (_name, words, flags, message) => {
    const got = parseRefactorWords(words, flags, root);
    expect(got.ok).toBe(false);
    if (!got.ok) {
      expect(got.error).toMatch(message);
      expect(got.error.split('\n')).toHaveLength(1);
      expect(got.error.length).toBeLessThan(400);
    }
  });

  it('lists every word once in the help, and marks what this version does not run', () => {
    const help = vocabularyHelp().join('\n');
    for (const w of [...SCOPE_WORDS, ...DEPTH_WORDS, ...OTHER_WORDS]) expect(help).toContain(`  ${w.word}`);
    for (const w of RESERVED_WORDS) expect(help).toContain(w);
    // every word runs in 9.0; only the reserved ones are named and not built
    expect(DEPTH_WORDS.filter((w) => w.runs).map((w) => w.word)).toEqual(['quick', 'default', 'deep']);
    expect([...SCOPE_WORDS, ...OTHER_WORDS].filter((w) => !w.runs)).toEqual([]);
    expect(help.split('\n').filter((l) => l.includes('[not in this version]'))).toHaveLength(0);
  });
});
