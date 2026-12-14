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
import { parsePurposeContent, parsePurposeFileDetailed, quoteBareSymbolItems, type PurposeParseFailure } from './parser.js';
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
