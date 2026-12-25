/**
 * #brief-start: which files a launch prompt sends to the start brief. A file
 * named in a sentence that tells the agent to keep out of it is never chosen;
 * a file named in a sentence that says what to change comes first; the first
 * line of the block names the files it covers.
 */
import { describe, expect, it } from 'vitest';
import { candidateTokens, startHeadLine } from './brief-start.js';

// The shape of a real launch prompt: the keep-out files come before the files to change.
const KEEP_OUT_FIRST = [
  'Others are editing `packages/paradigm/src/commands/migrate/v9-steps.ts` and `CLAUDE.md`: do not touch them.',
  'Edit only `packages/paradigm-mcp/src/utils/brief-start.ts` and its tests.',
].join('\n');

describe('candidateTokens: a keep-out sentence contributes no file', () => {
  it('the launch shape with the keep-out files first names only the files to change', () => {
    const tokens = candidateTokens(KEEP_OUT_FIRST);
    expect(tokens).toContain('packages/paradigm-mcp/src/utils/brief-start.ts');
    expect(tokens).not.toContain('packages/paradigm/src/commands/migrate/v9-steps.ts');
    expect(tokens).not.toContain('CLAUDE.md');
    expect(tokens[0]).toBe('packages/paradigm-mcp/src/utils/brief-start.ts');
  });

  it('"stay out of", "not yours" and "leave ... alone" each keep their sentence out', () => {
    const tokens = candidateTokens([
      'Stay out of `packages/a/src/one.ts`.',
      'The lockfile is not yours: `packages/b/src/two.ts`.',
      'Leave `packages/c/src/three.ts` alone.',
      'Change `packages/d/src/four.ts`.',
    ].join('\n'));
    expect(tokens).toEqual(['packages/d/src/four.ts']);
  });

  it('one sentence: text before the keep-out phrase is kept, text from the phrase on is dropped', () => {
    expect(candidateTokens('Edit only `a.ts` and `b.ts` (others are editing `c.ts`, `d.ts`: do not touch them).')).toEqual(['a.ts', 'b.ts']);
  });

  it('one sentence split at a semicolon: the clause before the keep-out phrase is kept', () => {
    const tokens = candidateTokens('Edit only `packages/x/one.ts`; do not touch `packages/y/two.ts`.');
    expect(tokens).toContain('packages/x/one.ts');
    expect(tokens).not.toContain('packages/y/two.ts');
  });

  it('a file named after "change" or "you own" is chosen before a file with no marker', () => {
    const tokens = candidateTokens([
      'Context: `packages/x/src/plain.ts` is the old shape.',
      'You own `packages/y/src/owned.ts`.',
    ].join('\n'));
    expect(tokens.indexOf('packages/y/src/owned.ts')).toBeLessThan(tokens.indexOf('packages/x/src/plain.ts'));
  });

  it('a prompt with no marker keeps every file in the order it is named', () => {
    expect(candidateTokens('Read `packages/a/src/a.ts` then `packages/b/src/b.ts`.')).toEqual([
      'packages/a/src/a.ts',
      'packages/b/src/b.ts',
    ]);
  });
});

describe('startHeadLine: the first line names the files it covers', () => {
  it('lists the covered files on the first line, after the start mark', () => {
    const head = startHeadLine('r-0123abcd', 'paradigm:builder', ['packages/a/src/one.ts', 'packages/b/src/two.ts']);
    const first = head.split('\n')[0];
    expect(first.startsWith('[paradigm brief r-0123abcd for paradigm:builder] ')).toBe(true);
    expect(first).toContain('packages/a/src/one.ts');
    expect(first).toContain('packages/b/src/two.ts');
  });
});
