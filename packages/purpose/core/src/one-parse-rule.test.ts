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
import { parsePurposeContent, parsePurposeFileDetailed, quoteBareSymbolItems, readTrapsAndChecks, serializePurposeFile, type PurposeParseFailure } from './parser.js';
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
    expect(r.data!.components!.checkout.signals).toEqual(['!order-placed']);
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
