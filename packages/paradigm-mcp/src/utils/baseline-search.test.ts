// @covers #AspectGraph:drift-search-bounded
/**
 * The search for a baseline in the rest of its file: the same places as hashing every window (the rule it replaced, kept
 * here as the reference), at most two of them, and a bounded amount of work whose overrun is no answer.
 */
import { describe, it, expect } from 'vitest';
import * as crypto from 'crypto';
import { baselinePlaces, findBaselineAgain, newSearchBudget, normalizeForHash, type BaselineRow } from './aspect-graph.js';

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const rowOf = (text: string[], start: number, over: Partial<BaselineRow> = {}): BaselineRow => ({
  start_line: start,
  end_line: start + text.length - 1,
  content_hash: sha(text.join('\n')),
  normalized_hash: sha(normalizeForHash(text.join('\n'))),
  materialized_at_commit: null,
  ...over,
});

/** The replaced rule: every window joined, normalized and hashed. */
function everyWindow(lines: string[], row: BaselineRow): number[] {
  const len = row.end_line - row.start_line + 1;
  const places: number[] = [];
  for (let start = 1; start + len - 1 <= lines.length; start++) {
    const text = lines.slice(start - 1, start - 1 + len).join('\n');
    if (start === row.start_line) continue;
    if ((row.content_hash !== null && sha(text) === row.content_hash)
      || (row.normalized_hash !== null && sha(normalizeForHash(text)) === row.normalized_hash)) places.push(start);
  }
  return places;
}

/** A small repeatable generator (mulberry32). */
function generator(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

// few different lines, so places repeat and overlap; blank, spaced, tabbed, CRLF and non-ASCII ones among them
const LINES = ['a', 'a', 'b', '', '  ', 'a b', 'a  b', 'a\tb ', ' a', 'a\r', '\r', 'é b', 'é\u00a0 b', '\ud800', '日本 b'];

describe('the search for a baseline text', () => {
  it('finds the places the every-window rule finds, on generated files', () => {
    const seen = { none: 0, one: 0, several: 0, spacing: 0, blank: 0 };
    for (let seed = 1; seed <= 6000; seed++) {
      const pick = generator(seed);
      const lines = Array.from({ length: 1 + pick(14) }, () => LINES[pick(LINES.length)]);
      const len = 1 + pick(Math.min(5, lines.length));
      const from = pick(lines.length - len + 1);
      const text = lines.slice(from, from + len);
      // the baseline is a window of the file, in other spacing at times, or a text of its own
      const kind = pick(4);
      const baseline = kind === 0 ? Array.from({ length: len }, () => LINES[pick(LINES.length)])
        : kind === 1 ? text.map((l) => l.replace(/ /g, '   ') + '  ') : text;
      const row = rowOf(baseline, 1 + pick(lines.length + 2), pick(5) === 0 ? { normalized_hash: null } : pick(5) === 0 ? { content_hash: null } : {});
      const expected = everyWindow(lines, row);
      const at = `seed ${seed}`;
      expect(baselinePlaces(lines, row, newSearchBudget()), at).toEqual(expected.slice(0, 2));
      expect(baselinePlaces(lines, row, newSearchBudget(), 1), at).toEqual(expected.slice(0, 1));
      seen[expected.length === 0 ? 'none' : expected.length === 1 ? 'one' : 'several']++;
      if (kind === 1 && expected.length > 0) seen.spacing++;
      if (expected.length > 0 && baseline.some((l) => l.trim() === '')) seen.blank++;
    }
    // each kind of file really came up
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(100);
  });

  it('stops at the second place', () => {
    const lines = Array.from({ length: 200_000 }, () => 'same');
    const row = rowOf(['same', 'same'], 1);
    const budget = newSearchBudget();
    const before = budget.left;
    expect(baselinePlaces(lines, row, budget)).toEqual([2, 3]);
    // two hash calls and the preparation of the file, not one call for each of its lines
    expect(before - budget.left).toBeLessThan(200_000 * 8 * 5 + 10_000);
  });

  it('gives no answer when the work would pass the limit, in a bounded time', () => {
    const lines = Array.from({ length: 1_000_000 }, (_, i) => `a = ${i % 97}`);
    const row = rowOf(Array.from({ length: 500_000 }, (_, i) => `b = ${i}`), 1);
    const began = performance.now();
    expect(baselinePlaces(lines, row, newSearchBudget())).toBeNull();
    // hashing every window of this file takes hours; the limit is about a second of work
    expect(performance.now() - began).toBeLessThan(20_000);
    expect(findBaselineAgain('/nowhere', '/nowhere/a.ts', lines, row, newSearchBudget())).toEqual({ state: 'not-searched' });
  }, 60_000);

  it('gives no answer when one place was found and the rest was not looked at', () => {
    const lines = ['x', 'k', 'y', ...Array.from({ length: 50 }, (_, i) => `z ${i}`)];
    const row = rowOf(['k'], 1);
    // enough for the preparation and a few windows
    const small = () => newSearchBudget(10_000);
    expect(baselinePlaces(lines, row, small())).toBeNull();
    // one place is all the offline check asks for
    expect(baselinePlaces(lines, row, small(), 1)).toEqual([2]);
  });

  it('shares one limit between the searches of a check', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `z ${i}`);
    const row = rowOf(['gone'], 1);
    const budget = newSearchBudget(1_000_000, 500_000);
    expect(baselinePlaces(lines, row, budget)).toEqual([]);
    expect(baselinePlaces(lines, row, budget)).toEqual([]);
    expect(baselinePlaces(lines, row, budget)).toBeNull();
    expect(budget.left).toBeGreaterThanOrEqual(0);
  });

  it('a file of an everyday size is searched to the end', () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => `  const value${i} = compute(${i}); // line ${i}`);
    const row = rowOf(lines.slice(18_000, 18_500), 40);
    expect(baselinePlaces(lines, row, newSearchBudget())).toEqual([18_001]);
  }, 30_000);
});
