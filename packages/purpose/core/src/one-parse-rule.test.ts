/**
 * T-2026-12-14-001 — the one .purpose parse rule: strict YAML plus the
 * documented column-0 symbol-key sugar. Bare `- !signal` / `- #component`
 * list items are rejected with a quoting hint; bulk loaders report a file that
 * does not parse instead of dropping it silently.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { parsePurposeContent, parsePurposeFileDetailed, quoteBareSymbolItems, readTrapsAndChecks, readSituations, readWaysIn, parseWayIn, checkSituationsForWrite, describeSituationIssue, serializePurposeFile, type PurposeParseFailure } from './parser.js';
import { MEDIUMS, EXPECTATION_SOURCES, WAY_IN_KINDS } from './types.js';
import { getAllPurposeFiles, extractComponents, extractSignals, extractAspects, extractFlows, extractGates } from './aggregator.js';
import { PurposeParseCache, parsePurposeFilesCached } from './parse-cache.js';

const BARE_SIGNAL = 'components:\n  checkout:\n    description: y\n    signals:\n      - !order-placed\n';
const BARE_COMPONENT = 'components:\n  checkout:\n    description: y\n    uses:\n      - #cart\n';
const COLON_IN_PLAIN = 'components:\n  checkout:\n    description: runs with discipline: auto set\n';

let tmp: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

describe('the one parse rule', () => {
  it('rejects a bare "- !signal" item with its line and a quoting hint', () => {
    const r = parsePurposeContent(BARE_SIGNAL);
    expect(r.isYamlValid).toBe(false);
    expect(r.data).toBeNull();
    expect(r.detailedErrors[0]).toMatchObject({ type: 'yaml', line: 5 });
    expect(r.errors[0]).toContain('Quote it: - "!order-placed"');
  });

  it('rejects a bare "- #component" item (strict YAML reads it as a comment)', () => {
    const r = parsePurposeContent(BARE_COMPONENT);
    expect(r.isYamlValid).toBe(false);
    expect(r.errors[0]).toContain('as a comment');
  });

  it('rejects what js-yaml rejects (unquoted ": " in a plain scalar)', () => {
    expect(() => yaml.load(COLON_IN_PLAIN)).toThrow();
    expect(parsePurposeContent(COLON_IN_PLAIN).isYamlValid).toBe(false);
  });

  it('keeps the documented column-0 symbol-key sugar', () => {
    const r = parsePurposeContent('#checkout:\n  description: y\n!order-placed:\n  description: fired\n~audited:\n  description: a\n  anchors: [src/a.ts]\n');
    expect(r.isYamlValid).toBe(true);
    expect(Object.keys(r.data!.components ?? {})).toEqual(['checkout']);
    expect(Object.keys(r.data!.signals ?? {})).toEqual(['order-placed']);
    expect(Object.keys(r.data!.aspects ?? {})).toEqual(['audited']);
  });

  it('file and string entry points give the same result', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'one-rule-'));
    const f = path.join(tmp, '.purpose');
    fs.writeFileSync(f, BARE_SIGNAL);
    expect(parsePurposeFileDetailed(f)).toEqual(parsePurposeContent(BARE_SIGNAL));
  });

  it('quoteBareSymbolItems repairs the legacy form with the old meaning', () => {
    const fixed = quoteBareSymbolItems(BARE_SIGNAL);
    expect(fixed).toContain('- "!order-placed"');
    const r = parsePurposeContent(fixed);
    expect(r.isYamlValid).toBe(true);
    expect((r.data!.components as Record<string, { signals?: string[] }>).checkout.signals).toEqual(['!order-placed']);
    expect(() => yaml.load(fixed)).not.toThrow();
  });
});

describe('bulk loaders report a file that does not parse', () => {
  function project(): string {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'one-rule-'));
    fs.mkdirSync(path.join(tmp, 'ok'));
    fs.mkdirSync(path.join(tmp, 'bad'));
    fs.writeFileSync(path.join(tmp, 'ok', '.purpose'), 'components:\n  fine:\n    description: ok\n');
    fs.writeFileSync(path.join(tmp, 'bad', '.purpose'), COLON_IN_PLAIN);
    return tmp;
  }

  it('getAllPurposeFiles hands failures to the collector', async () => {
    const root = project();
    const failures: PurposeParseFailure[] = [];
    const parsed = await getAllPurposeFiles(root, { failures });
    expect(parsed.map((p) => path.basename(path.dirname(p.filePath)))).toEqual(['ok']);
    expect(failures).toHaveLength(1);
    expect(failures[0].filePath).toBe(path.join(root, 'bad', '.purpose'));
    expect(failures[0].errors[0]).toContain('YAML syntax error');
  });

  it('getAllPurposeFiles warns on stderr when no collector is given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await getAllPurposeFiles(project());
    expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain('did not parse');
  });

  it('parsePurposeFilesCached reports the failure on every call, cached or not', () => {
    const root = project();
    const cache = new PurposeParseCache();
    const files = [path.join(root, 'ok', '.purpose'), path.join(root, 'bad', '.purpose')];
    for (let i = 0; i < 2; i++) {
      const failures: PurposeParseFailure[] = [];
      expect(parsePurposeFilesCached(files, cache, failures)).toHaveLength(1);
      expect(failures.map((f) => f.filePath)).toEqual([files[1]]);
    }
  });
});

describe('traps and checks: unchecked by the schema, read tolerantly', () => {
  const WITH_FIELDS = [
    'components:',
    '  as-lists:',
    '    description: a',
    '    traps:',
    '      - captain.ts parses this JSON; keep the impact key.',
    '      - "  second trap  "',
    '    checks:',
    '      - npx vitest run src/a.test.ts',
    '  as-strings:',
    '    description: b',
    '    traps: one sentence',
    '    checks: npm test',
    '  malformed:',
    '    description: c',
    '    traps:',
    '      - kept',
    '      - 42',
    '      - { not: a-string }',
    '      - ""',
    '    checks:',
    '      unit: npm test',
    '  number-and-null:',
    '    description: d',
    '    traps: 7',
    '    checks:',
    '  plain:',
    '    description: e',
    'features:',
    '  - id: array-item',
    '    description: f',
    '    traps: in an array-format item',
    '',
  ].join('\n');

  it('a file with list, string and malformed values parses with no errors', () => {
    const r = parsePurposeContent(WITH_FIELDS);
    expect(r.isYamlValid).toBe(true);
    expect(r.errors).toEqual([]);
    expect(Object.keys(r.data!.components ?? {})).toEqual(
      ['as-lists', 'as-strings', 'malformed', 'number-and-null', 'plain'],
    );
  });

  it('the reader returns lists, takes a string as one item, and reports what it ignored', () => {
    const items = parsePurposeContent(WITH_FIELDS).data!.components as Record<string, unknown>;

    expect(readTrapsAndChecks(items['as-lists'])).toEqual({
      traps: ['captain.ts parses this JSON; keep the impact key.', 'second trap'],
      checks: ['npx vitest run src/a.test.ts'],
      ignored: [],
    });
    expect(readTrapsAndChecks(items['as-strings'])).toEqual({
      traps: ['one sentence'],
      checks: ['npm test'],
      ignored: [],
    });
    expect(readTrapsAndChecks(items['malformed'])).toEqual({
      traps: ['kept'],
      checks: [],
      ignored: [
        { field: 'traps', index: 1, value: 42 },
        { field: 'traps', index: 2, value: { not: 'a-string' } },
        { field: 'traps', index: 3, value: '' },
        { field: 'checks', value: { unit: 'npm test' } },
      ],
    });
    // A bare number is ignored and reported; an empty key (null) is just absent.
    expect(readTrapsAndChecks(items['number-and-null'])).toEqual({
      traps: [],
      checks: [],
      ignored: [{ field: 'traps', value: 7 }],
    });
    const empty = { traps: [], checks: [], ignored: [] };
    expect(readTrapsAndChecks(items['plain'])).toEqual(empty);
    for (const notAnItem of [undefined, null, 'text', 3, ['traps']]) {
      expect(readTrapsAndChecks(notAnItem)).toEqual(empty);
    }
  });

  it('a parse then serialize round trip (the lint --fix rewrite) keeps both keys as written', () => {
    const data = parsePurposeContent(WITH_FIELDS).data!;
    const again = parsePurposeContent(serializePurposeFile(data)).data!;
    const before = data.components as unknown as Record<string, Record<string, unknown>>;
    const after = again.components as unknown as Record<string, Record<string, unknown>>;
    for (const id of ['as-lists', 'as-strings', 'malformed', 'number-and-null']) {
      expect(after[id].traps).toEqual(before[id].traps);
      expect(after[id].checks).toEqual(before[id].checks);
    }
    expect(after['as-strings'].traps).toBe('one sentence');
    expect((again.features as unknown as Array<Record<string, unknown>>)[0].traps).toBe('in an array-format item');
    expect('traps' in after['plain']).toBe(false);
    expect('checks' in after['plain']).toBe(false);
  });
});

describe('the converted old-format files parse (strict YAML too)', () => {
  const repoRoot = path.resolve(__dirname, '../../../..');
  // Counts taken before the conversion with the old tolerant parser; the
  // conversion only quoted keys and items, so the symbol sets are unchanged.
  const CONVERTED: Record<string, [number, number, number, number, number]> = {
    // [components, signals, aspects, flows, gates]
    'packages/sentinel/.purpose': [26, 5, 58, 4, 1],
    'packages/sentinel/ui/.purpose': [21, 5, 2, 3, 0],
    'packages/sentinel-rs/.purpose': [3, 0, 8, 0, 0],
    'packages/conductor/Sources/Conductor/Services/.purpose': [12, 3, 3, 3, 0],
    'packages/conductor/Sources/Conductor/Symphony/.purpose': [9, 8, 2, 5, 2],
  };
  for (const [rel, expected] of Object.entries(CONVERTED)) {
    it(rel, () => {
      const abs = path.join(repoRoot, rel);
      const content = fs.readFileSync(abs, 'utf8');
      expect(() => yaml.load(content)).not.toThrow();
      const r = parsePurposeContent(content);
      expect(r.isYamlValid).toBe(true);
      const pf = [{ filePath: abs, data: r.data! }];
      expect([
        extractComponents(pf).size,
        extractSignals(pf).size,
        extractAspects(pf).size,
        extractFlows(pf).size,
        extractGates(pf).size,
      ]).toEqual(expected);
    });
  }
});

// @keeps guards the tolerant readers for situations and ways_in: every malformed shape is skipped or read down, and reported
describe('situations and ways_in (9.0): kept as written, read by one tolerant reader', () => {
  const FLOW = [
    'flows:',
    '  profile-edit:',
    '    description: A signed-in person changes their profile.',
    "    steps: ['#profile-form', '^profile-owner', '#profile-store', '!profile-updated']",
    "    ways_in: ['http:PUT /api/profile', 'ui:/settings/profile']",
    '    situations:',
    '      - id: late-correction',
    '        when: A person corrects their date of birth a week after signing up.',
    '        expect:',
    '          - { medium: record,  text: The stored date is the corrected one. }',
    '          - { medium: message, text: "The history line says what changed, from what to what." }',
    '        source: real-case',
    '        ref: T-2026-11-02-004',
    '',
  ].join('\n');

  it("the spec's example loads, survives the schema, and reads back whole", () => {
    const r = parsePurposeContent(FLOW);
    expect(r.errors).toEqual([]);
    const [flow] = [...extractFlows([{ filePath: '/x/.purpose', data: r.data! }]).values()];
    expect(readWaysIn(flow.item).waysIn).toEqual(['http:PUT /api/profile', 'ui:/settings/profile']);
    expect(readSituations(flow.item)).toEqual({
      situations: [
        {
          id: 'late-correction',
          when: 'A person corrects their date of birth a week after signing up.',
          expect: [
            { medium: 'record', text: 'The stored date is the corrected one.' },
            { medium: 'message', text: 'The history line says what changed, from what to what.' },
          ],
          source: 'real-case',
          ref: 'T-2026-11-02-004',
        },
      ],
      ignored: [],
    });
    // Written back, the keys are still there.
    const again = parsePurposeContent(serializePurposeFile(r.data!)).data!;
    expect(readSituations((again.flows as Record<string, unknown>)['profile-edit']).situations).toHaveLength(1);
  });

  it('keeps them on an array-format flow and on a component', () => {
    const r = parsePurposeContent(
      [
        'components:',
        '  store:',
        '    description: Stores things.',
        '    ways_in: job:nightly',
        '    situations:',
        '      - { id: empty, when: Nothing is stored yet., expect: [{ medium: record, text: An empty list. }] }',
        'flows:',
        '  - name: save',
        "    steps: ['#store']",
        '    ways_in: [cli:save]',
        '    situations:',
        '      - { id: twice, when: Saved twice., expect: [{ medium: record, text: One record. }] }',
        '',
      ].join('\n'),
    );
    expect(r.errors).toEqual([]);
    const pf = [{ filePath: '/x/.purpose', data: r.data! }];
    const store = extractComponents(pf).get('store')!.item;
    expect(readWaysIn(store).waysIn).toEqual(['job:nightly']);
    expect(readSituations(store).situations[0]).toMatchObject({ id: 'empty', source: 'assumed' });
    const save = extractFlows(pf).get('save')!.item;
    expect(readWaysIn(save).waysIn).toEqual(['cli:save']);
    expect(readSituations(save).situations[0].id).toBe('twice');
  });

  it('an old file with neither key reads as empty, and the schema is not tightened: any shape still loads', () => {
    const old = parsePurposeContent('flows:\n  a:\n    description: x\ncomponents:\n  c:\n    description: y\n');
    expect(old.errors).toEqual([]);
    expect(readSituations((old.data!.flows as Record<string, unknown>).a)).toEqual({ situations: [], ignored: [] });
    expect(readWaysIn((old.data!.components as Record<string, unknown>).c)).toEqual({ waysIn: [], ignored: [] });

    const odd = parsePurposeContent('flows:\n  a:\n    description: x\n    situations: just a sentence\n    ways_in: { not: a list }\ncomponents:\n  c:\n    description: y\n    situations: 7\n');
    expect(odd.isYamlValid).toBe(true);
    expect(odd.errors).toEqual([]);
    const flow = (odd.data!.flows as Record<string, unknown>).a;
    expect(readSituations(flow)).toEqual({ situations: [], ignored: [{ issue: 'not-a-list', effect: 'dropped' }] });
    expect(readWaysIn(flow)).toEqual({ waysIn: [], ignored: [{ issue: 'not-a-list' }] });
  });

  const ok = { id: 'a-case', when: 'Something happens.', expect: [{ medium: 'record', text: 'It is stored.' }] };
  const dropped: Array<[string, unknown, string]> = [
    ['a string member', 'a sentence', 'not-a-mapping'],
    ['null', null, 'not-a-mapping'],
    ['no id', { ...ok, id: undefined }, 'bad-id'],
    ['an id with a capital', { ...ok, id: 'A-case' }, 'bad-id'],
    ['an id with a space', { ...ok, id: 'a case' }, 'bad-id'],
    ['an id with a zero-width space', { ...ok, id: 'a\u200b-case' }, 'bad-id'],
    ['an id over 64 characters', { ...ok, id: 'a'.repeat(65) }, 'bad-id'],
    ['no when', { ...ok, when: undefined }, 'bad-when'],
    ['a blank when', { ...ok, when: '   ' }, 'bad-when'],
    ['a when over 240 characters', { ...ok, when: 'x'.repeat(241) }, 'bad-when'],
    ['a when with a bidi override', { ...ok, when: 'Something\u202e happens.' }, 'bad-when'],
    ['no expect', { ...ok, expect: undefined }, 'bad-expect'],
    ['an empty expect', { ...ok, expect: [] }, 'bad-expect'],
    ['five expectations', { ...ok, expect: Array(5).fill(ok.expect[0]) }, 'bad-expect'],
    ['an expectation that is a string', { ...ok, expect: ['It is stored.'] }, 'bad-expect'],
    ['a medium nobody defined', { ...ok, expect: [{ medium: 'database', text: 'x' }] }, 'bad-expect'],
    ['an expectation with no text', { ...ok, expect: [{ medium: 'record' }] }, 'bad-expect'],
  ];
  it.each(dropped)('drops and reports %s', (_name, member, issue) => {
    const read = readSituations({ situations: [member, { ...ok, id: 'kept' }] });
    expect(read.situations.map((s) => s.id)).toEqual(['kept']);
    expect(read.ignored).toHaveLength(1);
    expect(read.ignored[0]).toMatchObject({ issue, index: 0, effect: 'dropped' });
    expect(describeSituationIssue(read.ignored[0])).toMatch(/^situations\[0\]/);
  });

  const readDown: Array<[string, Record<string, unknown>, string[]]> = [
    ['confirmed with no ref', { source: 'confirmed' }, ['source-without-ref']],
    ['real-case with no ref', { source: 'real-case' }, ['source-without-ref']],
    ['confirmed with a blank ref', { source: 'confirmed', ref: '  ' }, ['bad-ref', 'source-without-ref']],
    ['confirmed with a ref that is not text', { source: 'confirmed', ref: ['T-1'] }, ['bad-ref', 'source-without-ref']],
    ['a source nobody defined', { source: 'verified', ref: 'T-1' }, ['unknown-source']],
    ['a source that is not text', { source: true }, ['unknown-source']],
  ];
  it.each(readDown)('reads %s as assumed, and reports it', (_name, extra, issues) => {
    const read = readSituations({ situations: [{ ...ok, ...extra }] });
    expect(read.situations).toHaveLength(1);
    expect(read.situations[0].source).toBe('assumed');
    expect(read.ignored.map((i) => i.issue)).toEqual(issues);
    expect(read.ignored.every((i) => i.effect === 'downgraded')).toBe(true);
  });

  it('believes a source only with what it rests on, and reads an absent source as assumed', () => {
    const read = readSituations({
      situations: [
        { ...ok, id: 'one', source: 'confirmed', ref: 'Founder, 2026-12-23: "the stored date is the corrected one"' },
        { ...ok, id: 'two', source: 'real-case', ref: 'T-2026-11-02-004' },
        { ...ok, id: 'three' },
        { ...ok, id: 'four', source: 'assumed', ref: 'a guess, noted' },
        { ...ok, id: 'one' },
      ],
    });
    expect(read.situations.map((s) => [s.id, s.source])).toEqual([['one', 'confirmed'], ['two', 'real-case'], ['three', 'assumed'], ['four', 'assumed']]);
    expect(read.ignored).toEqual([{ issue: 'duplicate-id', index: 4, id: 'one', effect: 'dropped' }]);
  });

  it('never throws, whatever it is handed', () => {
    for (const item of [null, undefined, 3, 'x', [], { situations: null }, { situations: [[]] }, { situations: [{ id: {}, when: [], expect: {} }] }, { ways_in: [null, 3, {}] }]) {
      expect(() => readSituations(item)).not.toThrow();
      expect(() => readWaysIn(item)).not.toThrow();
    }
  });

  const ways: Array<[unknown, string | null]> = [
    ['http:PUT /api/profile', 'http:PUT /api/profile'],
    ['  cli:reindex  ', 'cli:reindex'],
    ['http:PUT   /api/x', 'http:PUT /api/x'],
    ['hook:PreToolUse(Edit|Write)', 'hook:PreToolUse(Edit|Write)'],
    ['ui:/settings/profile', 'ui:/settings/profile'],
    ['/settings/profile', null],
    ['ftp:x', null],
    ['cli:', null],
    [':x', null],
    ['cli:re\u200bindex', null],
    [`cli:${'x'.repeat(200)}`, null],
    [7, null],
  ];
  it.each(ways)('a way in %j reads %j', (value, expected) => {
    expect(parseWayIn(value)?.text ?? null).toBe(expected);
  });

  it('reads ways_in as a list, reports what is not one, and drops a repeat', () => {
    expect(readWaysIn({ ways_in: ['cli:a', 'nope', 'cli:a', 'job:b'] })).toEqual({
      waysIn: ['cli:a', 'job:b'],
      ignored: [{ issue: 'bad-entry', index: 1 }, { issue: 'duplicate', index: 2 }],
    });
  });

  it('the writer refuses what the reader would skip or read down', () => {
    expect(checkSituationsForWrite({ situations: [ok], ways_in: ['cli:a'] })).toEqual({ ok: true, situations: [{ ...ok, source: 'assumed' }], waysIn: ['cli:a'] });
    expect(checkSituationsForWrite({})).toEqual({ ok: true, situations: [], waysIn: [] });
    const minted = checkSituationsForWrite({ situations: [{ ...ok, source: 'confirmed' }] });
    expect(minted.ok).toBe(false);
    expect(minted.ok === false && minted.errors.join(' ')).toMatch(/source confirmed or real-case needs ref/);
    expect(checkSituationsForWrite({ ways_in: ['nope'] }).ok).toBe(false);
  });

  it('the vocabularies are the closed lists of the spec', () => {
    expect([...MEDIUMS]).toEqual(['program', 'record', 'file', 'rendered', 'message', 'document', 'access']);
    expect([...EXPECTATION_SOURCES]).toEqual(['confirmed', 'real-case', 'assumed']);
    expect([...WAY_IN_KINDS]).toEqual(['cli', 'mcp', 'http', 'hook', 'ui', 'file', 'job']);
  });
});
