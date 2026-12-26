// @covers #purpose-parser:yaml-aliases-bounded
/** A document whose aliases stand for more than a program can walk is refused before anything walks it. */
import { describe, it, expect } from 'vitest';
import * as yaml from 'js-yaml';
import { parsePurposeContent, yamlAliasesTooLarge } from './index.js';

const doubling = (levels: number) =>
  `components:\n  a:\n    description: a\n    properties:\n      l0: &l0 [x, x]\n${Array.from({ length: levels }, (_, i) => `      l${i + 1}: &l${i + 1} [*l${i}, *l${i}]\n`).join('')}`;
const tooLarge = (text: string, max?: number) => yamlAliasesTooLarge(yaml.load(text), text, max);

describe('the aliases of a YAML document', () => {
  it('a short file that doubles its values many times does not parse, and says why, at once', () => {
    const began = performance.now();
    const r = parsePurposeContent(doubling(60));
    expect(r).toMatchObject({ data: null, isYamlValid: false });
    expect(r.errors[0]).toContain('aliases');
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it('a long text that is aliased many times counts each time', () => {
    const text = `a: &a "${'x'.repeat(2000)}"\nb: [${'*a, '.repeat(2000)}]\n`;
    expect(tooLarge(text, 1_000_000)).toBe(true);
    expect(tooLarge(text)).toBe(false);
  });

  it('a list that contains itself, and aliases that nest without end, are too large', () => {
    expect(tooLarge('a: &a [*a]\n')).toBe(true);
    const chain = (n: number) => `x0: &x0 [1]\n${Array.from({ length: n }, (_, i) => `x${i + 1}: &x${i + 1} [*x${i}]\n`).join('')}`;
    expect(tooLarge(chain(5000))).toBe(true);
    expect(tooLarge(chain(500))).toBe(false);
  });

  it('ordinary aliases, and plain YAML of any size, are not', () => {
    expect(parsePurposeContent(doubling(3)).isYamlValid).toBe(true);
    expect(tooLarge(`a: [${'1,'.repeat(200_000)}]\n`, 0)).toBe(false);
    expect(tooLarge(`${Array.from({ length: 20_000 }, (_, i) => `k${i}:\n`).join('')}`, 0)).toBe(false);
    expect(tooLarge('', 0)).toBe(false);
  });
});
