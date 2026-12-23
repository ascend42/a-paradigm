// @keeps guards the tag grammar: each refusal branch of the parser and the validator, which no obligation names
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  parseCheckTags,
  scanCheckTags,
  validateCheckTags,
  CHECK_TAG_INVALID_PER_FILE,
  CHECK_TAG_MAX_FILE_BYTES,
  type TagTarget,
} from './check-tags.js';

/** A tag line, assembled so this file's own source never holds one by accident. */
const AT = '@';
const line = (leader: string, body: string): string => `${leader} ${AT}${body}`;

describe('parseCheckTags: the fixed form', () => {
  const valid: Array<[string, string, Record<string, unknown>]> = [
    ['a gate case', line('//', 'covers ^profile-owner:refused'), { symbol: '^profile-owner', name: 'refused', key: '^profile-owner:refused' }],
    [
      'a situation through the real entry',
      line('//', 'covers $profile-edit:late-correction via http:PUT /api/profile'),
      { symbol: '$profile-edit', name: 'late-correction', via: 'http:PUT /api/profile', through: 'real', key: '$profile-edit:late-correction via http:PUT /api/profile' },
    ],
    [
      'the handler behind a way in',
      line('//', 'covers $profile-edit:late-correction behind http:PUT /api/profile'),
      { via: 'http:PUT /api/profile', through: 'handler', key: '$profile-edit:late-correction via http:PUT /api/profile' },
    ],
    ['a round trip with where it is seen', line('//', 'covers #profile-store:round-trip seen record'), { name: 'round-trip', seen: 'record', key: '#profile-store:round-trip' }],
    ['a way in with seen', line('#', 'covers #cli:entry via cli:reindex seen output'), { via: 'cli:reindex', seen: 'output' }],
    ['a python comment', line('#', 'covers !profile-updated:observed'), { symbol: '!profile-updated' }],
    ['a sql comment', line('--', 'covers ^owner:allowed'), { name: 'allowed' }],
    ['an html comment', `<!-- ${AT}covers ^owner:allowed -->`, { name: 'allowed' }],
    ['a block comment on one line', `/* ${AT}covers ^owner:allowed */`, { name: 'allowed' }],
    ['a jsdoc continuation line', `   * ${AT}covers ^owner:allowed`, { name: 'allowed' }],
    ['a lisp comment', line(';;', 'covers ^owner:allowed'), { name: 'allowed' }],
    ['a tex comment', line('%', 'covers ^owner:allowed'), { name: 'allowed' }],
    ['crlf line ends', `${line('//', 'covers ^owner:allowed')}\r`, { name: 'allowed' }],
  ];
  it.each(valid)('%s', (_name, text, expected) => {
    const parsed = parseCheckTags(`const x = 1;\n${text}\n`);
    expect(parsed.invalid).toEqual([]);
    expect(parsed.covers).toHaveLength(1);
    expect(parsed.covers[0]).toMatchObject({ line: 2, ...expected });
  });

  const invalid: Array<[string, string, string]> = [
    ['the singular word', line('//', 'cover ^owner:allowed'), 'malformed'],
    ['another case', line('//', 'Covers ^owner:allowed'), 'malformed'],
    ['no obligation', line('//', 'covers ^owner'), 'malformed'],
    ['no symbol prefix', line('//', 'covers owner:allowed'), 'malformed'],
    ['a colon after the word', line('//', 'covers: ^owner:allowed'), 'malformed'],
    ['nothing after the word', line('//', 'covers'), 'malformed'],
    ['a way in with no kind', line('//', 'covers $f:case via /api/profile'), 'malformed'],
    ['a way in of an unknown kind', line('//', 'covers $f:case via ftp:x'), 'malformed'],
    ['a zero-width space inside the word', `// ${AT}co\u200bvers ^owner:allowed`, 'invisible-characters'],
    ['a zero-width joiner inside the symbol', line('//', 'covers ^own\u200der:allowed'), 'invisible-characters'],
    ['a bidi override at the end', line('//', 'covers ^owner:allowed\u202e'), 'invisible-characters'],
    ['a non-ASCII letter in the symbol', line('//', 'covers ^ownér:allowed'), 'invisible-characters'],
    ['a round trip with nowhere it is seen', line('//', 'covers #store:round-trip'), 'seen-required'],
    ['a round trip seen as a return value', line('//', 'covers #store:round-trip seen return'), 'return-value-only'],
    ['a round trip seen as a value', line('//', 'covers #store:round-trip seen value'), 'return-value-only'],
    ['seen somewhere that is not a medium', line('//', 'covers #store:round-trip seen memory'), 'unknown-seen'],
    ['a keeps reason under 8 characters', line('//', 'keeps short'), 'keeps-too-short'],
    ['a keeps reason over 200 characters', line('//', `keeps ${'x'.repeat(201)}`), 'too-long'],
    ['a tag line over the length cap', line('//', `covers ^owner:allowed via http:GET /${'a'.repeat(500)}`), 'too-long'],
  ];
  it.each(invalid)('refuses %s', (_name, text, issue) => {
    const parsed = parseCheckTags(`${text}\n`);
    expect(parsed.covers).toEqual([]);
    expect(parsed.keeps).toBeUndefined();
    expect(parsed.invalidTotal).toBe(1);
    expect(parsed.invalid[0]).toMatchObject({ line: 1, issue });
    // What is shown back holds nothing a reader cannot see.
    expect(parsed.invalid[0].text).not.toMatch(/[\u200b-\u200f\u202a-\u202e]/);
  });

  const notTags: Array<[string, string]> = [
    ['a tag after code on the same line', `foo(); // ${AT}covers ^owner:allowed`],
    ['a tag inside a string', `const s = '${AT}covers ^owner:allowed';`],
    ['another at-word', line('//', 'param name the name')],
    ['a vitest directive', line('//', 'vitest-environment node')],
    ['an email address', '// write to someone@covers.example'],
  ];
  it.each(notTags)('does not read %s as a tag', (_name, text) => {
    const parsed = parseCheckTags(`${text}\n`);
    expect(parsed.covers).toEqual([]);
    expect(parsed.invalidTotal).toBe(0);
  });

  it('reads a keeps reason, and reports a second one', () => {
    const parsed = parseCheckTags([line('//', 'keeps guards the date parser\'s 14 locale branches'), line('//', 'keeps a second reason here')].join('\n'));
    expect(parsed.keeps).toEqual({ line: 1, reason: "guards the date parser's 14 locale branches" });
    expect(parsed.invalid).toEqual([expect.objectContaining({ line: 2, issue: 'duplicate' })]);
  });

  it('binds a tag to the next test title in JS and TS, and to the file elsewhere', () => {
    const text = [
      line('//', 'covers ^owner:refused'),
      line('//', 'covers ^owner:allowed'),
      '',
      "it('refuses a stranger', () => {});",
      line('//', 'covers !saved:observed'),
      'const unrelated = 1;',
    ].join('\n');
    const bound = parseCheckTags(text, { titles: true });
    expect(bound.covers.map((c) => [c.key, c.test])).toEqual([
      ['^owner:refused', 'refuses a stranger'],
      ['^owner:allowed', 'refuses a stranger'],
      ['!saved:observed', undefined],
    ]);
    expect(parseCheckTags(text).covers.every((c) => c.test === undefined)).toBe(true);
  });

  it('binds a tag before it.each to the title after the table, on one line or where the table closes', () => {
    const text = [
      line('//', 'covers ^owner:refused'),
      "it.each(cases)('refuses %s', (who) => {});",
      line('//', 'covers ^owner:allowed'),
      'test.each([',
      "  ['the owner', wrap('a')],",
      "  ['an admin', 2],",
      "])('lets %s in', (who) => {});",
      line('//', 'covers !saved:observed'),
      'describe.each`',
      '  kind',
      "  ${'a'}",
      "`('saves $kind', () => {});",
      line('//', 'covers #cart:round-trip seen file'),
      'it.each(rows)(titleOf, () => {});',
      "it('a later test', () => {});",
    ].join('\n');
    const bound = parseCheckTags(text, { titles: true });
    expect(bound.invalid).toEqual([]);
    expect(bound.covers.map((c) => [c.key, c.test])).toEqual([
      ['^owner:refused', 'refuses %s'],
      ['^owner:allowed', 'lets %s in'],
      ['!saved:observed', 'saves $kind'],
      // a title that is not a string literal binds nothing, and the next test's title is not borrowed
      ['#cart:round-trip', undefined],
    ]);
  });

  it('reports the same tag written twice for one test', () => {
    const parsed = parseCheckTags([line('//', 'covers ^owner:refused'), line('//', 'covers ^owner:refused')].join('\n'));
    expect(parsed.covers).toHaveLength(1);
    expect(parsed.invalid[0]).toMatchObject({ line: 2, issue: 'duplicate' });
  });
});

describe('parseCheckTags: hostile input', () => {
  it('reads 2 MB of near matches quickly, keeps a bounded list and counts the rest', () => {
    const near = `${line('//', 'covers #a:')}\n`;
    const text = near.repeat(Math.floor(CHECK_TAG_MAX_FILE_BYTES / near.length));
    const started = Date.now();
    const parsed = parseCheckTags(text, { titles: true });
    const ms = Date.now() - started;
    expect(parsed.covers).toEqual([]);
    expect(parsed.invalid).toHaveLength(CHECK_TAG_INVALID_PER_FILE);
    expect(parsed.invalidTotal).toBe(Math.floor(CHECK_TAG_MAX_FILE_BYTES / near.length));
    expect(ms).toBeLessThan(3000);
  });

  it('reads one 2 MB line that opens like a tag without running a pattern over it', () => {
    const started = Date.now();
    const parsed = parseCheckTags(`${line('//', 'covers ')}${'^a:b via http:'.repeat(150_000)}`);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(parsed.invalid).toEqual([expect.objectContaining({ issue: 'too-long' })]);
  });

  it('reads 2 MB of at-signs with no comment leader quickly', () => {
    const started = Date.now();
    const parsed = parseCheckTags(`${AT}covers `.repeat(250_000));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(parsed.invalidTotal).toBe(0);
  });
});

describe('scanCheckTags and validateCheckTags', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-tags-'));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (rel: string, body: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  const target = (keys: string[], waysIn: string[] = []): TagTarget => ({
    keys: new Set(keys),
    names: new Set(keys.map((k) => k.slice(k.indexOf(':') + 1).split(' via ')[0])),
    viaNames: new Set(keys.filter((k) => k.includes(' via ')).map((k) => k.slice(k.indexOf(':') + 1).split(' via ')[0])),
    waysIn,
  });
  const symbols: Record<string, TagTarget> = {
    '^owner': target(['^owner:allowed', '^owner:refused']),
    '$edit': target(['$edit:steps', '$edit:late via http:PUT /p', '$edit:late via ui:/p'], ['http:PUT /p', 'ui:/p']),
    '#store': target(['#store:round-trip']),
    '~audited': target([]),
  };
  const lookup = (s: string): TagTarget | null => symbols[s] ?? null;

  it('builds both directions and lists every tag that names nothing real', () => {
    write(
      'tests/a.test.ts',
      [
        line('//', 'covers ^owner:refused'),
        "it('refuses', () => {});",
        line('//', 'covers $edit:late via http:PUT /p'),
        "it('late through the server', () => {});",
        line('//', 'covers #ghost:round-trip seen record'),
        line('//', 'covers ^owner:denied'),
        line('//', 'covers $edit:late via cli:nope'),
        line('//', 'covers $edit:late'),
        line('//', 'covers ~audited:applied'),
      ].join('\n'),
    );
    write('tests/b_test.py', [line('#', 'covers ^owner:refused'), line('#', 'covers $edit:late behind ui:/p')].join('\n'));
    write('tests/c.test.ts', line('//', 'keeps guards the rounding table, twelve branches'));
    write('tests/none.test.ts', 'it("x", () => {});\n');
    const scan = scanCheckTags(root, ['tests/a.test.ts', 'tests/b_test.py', 'tests/c.test.ts', 'tests/none.test.ts', '../outside.test.ts']);
    expect(scan.scanned).toBe(4);
    expect(scan.skipped).toEqual(['../outside.test.ts']);

    const v = validateCheckTags(scan, lookup);
    expect(v.byObligation).toEqual({
      '^owner:refused': ['tests/a.test.ts', 'tests/b_test.py'],
      '$edit:late via http:PUT /p': ['tests/a.test.ts'],
    });
    // The handler was called directly: recorded apart from the real entry.
    expect(v.behind).toEqual({ '$edit:late via ui:/p': ['tests/b_test.py'] });
    expect(v.byFile['tests/a.test.ts']).toEqual({
      covers: ['$edit:late via http:PUT /p', '^owner:refused'],
      granularity: 'test',
      tests: { '^owner:refused': ['refuses'], '$edit:late via http:PUT /p': ['late through the server'] },
    });
    expect(v.byFile['tests/b_test.py']).toEqual({ covers: ['$edit:late via ui:/p', '^owner:refused'], granularity: 'file', behind: ['$edit:late via ui:/p'] });
    expect(v.byFile['tests/c.test.ts']).toEqual({ covers: [], keeps: 'guards the rounding table, twelve branches', granularity: 'file' });
    expect(v.byFile['tests/none.test.ts']).toBeUndefined();
    expect(v.valid).toBe(4);
    expect(v.invalid.map((i) => [i.file, i.line, i.issue])).toEqual([
      ['tests/a.test.ts', 5, 'unknown-symbol'],
      ['tests/a.test.ts', 6, 'unknown-obligation'],
      ['tests/a.test.ts', 7, 'unknown-way-in'],
      ['tests/a.test.ts', 8, 'via-required'],
      ['tests/a.test.ts', 9, 'unknown-obligation'],
    ]);
    expect(v.invalidTotal).toBe(5);
    expect(v.invalid[1].hint).toBe('^owner has: allowed, refused');
  });

  it('never follows a symbolic link and skips a file over the size cap', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'check-tags-out-'));
    try {
      fs.writeFileSync(path.join(outside, 'secret.test.ts'), line('//', 'covers ^owner:refused'));
      fs.mkdirSync(path.join(root, 'tests'));
      fs.symlinkSync(path.join(outside, 'secret.test.ts'), path.join(root, 'tests', 'link.test.ts'));
      write('tests/big.test.ts', `${line('//', 'covers ^owner:refused')}\n${'x'.repeat(CHECK_TAG_MAX_FILE_BYTES)}`);
      const scan = scanCheckTags(root, ['tests/link.test.ts', 'tests/big.test.ts', 'tests/missing.test.ts']);
      expect(scan.files).toEqual({});
      expect(scan.skipped.sort()).toEqual(['tests/big.test.ts', 'tests/link.test.ts', 'tests/missing.test.ts']);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('counts invalid tags past the cap instead of dropping them', () => {
    write('tests/many.test.ts', `${line('//', 'covers #ghost:steps')}\n`.repeat(5).split('\n').map((l, i) => (l ? `${l}-${i}` : l)).join('\n'));
    const v = validateCheckTags(scanCheckTags(root, ['tests/many.test.ts']), lookup, 2);
    expect(v.invalid).toHaveLength(2);
    expect(v.invalidTotal).toBe(5);
  });
});
