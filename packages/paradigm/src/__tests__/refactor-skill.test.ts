// @covers #refactor-skill:round-trip seen document
/**
 * The `refactor` skill's trigger rule (plugins/paradigm/skills/refactor/SKILL.md).
 *
 * A skill is started by a model reading its description, which no test can
 * run. What can be held: the description states a rule, the skill body
 * documents a simple matcher for that rule, and this table asserts the matcher
 * on real prompts, the ordinary "refactor this function" among them. If the
 * description or the documented matcher changes, this file changes with it.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

const SKILL = path.resolve(__dirname, '..', '..', '..', '..', 'plugins', 'paradigm', 'skills', 'refactor', 'SKILL.md');
const text = fs.readFileSync(SKILL, 'utf8');
const front = yaml.load(text.split('---')[1]) as { name: string; description: string; 'argument-hint': string };

const SCOPE_WORDS = ['project', 'ledger', 'tests', 'docs', 'agents', 'home'];
const VERBS = ['assess', 'clean up', 'bring up to date', 'update', 'audit'];

/** The matcher the skill documents under "When this skill applies". */
function matches(prompt: string): boolean {
  const p = prompt.toLowerCase().replace(/\s+/g, ' ');
  if (p.includes('paradigm refactor') || p.includes('/paradigm:refactor')) return true;
  const word = (w: string): boolean => new RegExp(`\\b${w}\\b`).test(p);
  return word('paradigm') && SCOPE_WORDS.some(word) && VERBS.some((v) => p.includes(v));
}

const YES = [
  'paradigm refactor',
  'Paradigm refactor',
  'paradigm refactor quick',
  'paradigm refactor deep tests',
  'paradigm refactor tests deep',
  'paradigm refactor docs',
  'paradigm refactor status',
  'paradigm refactor continue',
  'paradigm refactor home',
  "paradigm refactor '#checkout' quick",
  'ok, paradigm refactor ledger please',
  '/paradigm:refactor deep',
  'have Paradigm assess the project',
  "ask paradigm to clean up this project's ledger",
  'can Paradigm bring the docs up to date? I mean bring up to date the Paradigm docs',
  'Paradigm: audit the agents and notes',
  'update the Paradigm layer of this project',
];

const NO = [
  'refactor this function',
  'can you refactor the auth module',
  'refactor the tests in packages/api',
  'please refactor src/routes/users.ts into smaller files',
  'clean up the docs folder',
  'update the project dependencies',
  'assess the tests for flakiness',
  'what does paradigm do?',
  'run paradigm doctor',
  'paradigm migrate --dry-run',
  'refactor the paradigm-mcp loader',
  'is this a new paradigm for the project?',
];

describe('the refactor skill', () => {
  it('has the name, the argument hint and a short description', () => {
    expect(front.name).toBe('refactor');
    expect(front['argument-hint']).toContain('quick | deep');
    expect(front.description.length).toBeLessThanOrEqual(600);
  });

  it('states its rule in the description: the phrase, the scope words, and never for code', () => {
    const d = front.description;
    expect(d).toContain('"paradigm refactor"');
    expect(d).toContain('ONLY');
    for (const w of SCOPE_WORDS) expect(d).toContain(w);
    expect(d).toMatch(/Never for refactoring code, functions, files or modules/);
  });

  it('documents the matcher this test runs', () => {
    expect(text).toContain('the phrase `paradigm refactor`');
    for (const w of SCOPE_WORDS) expect(text).toContain(`\`${w}\``);
    for (const v of VERBS) expect(text).toContain(`\`${v}\``);
    expect(text).toContain('refactor-skill.test.ts');
  });

  it.each(YES)('applies to: %s', (prompt) => {
    expect(matches(prompt)).toBe(true);
  });

  it.each(NO)('does not apply to: %s', (prompt) => {
    expect(matches(prompt)).toBe(false);
  });

  it('is a launcher: it runs the quick read first, names continue, close and status, and forbids committing', () => {
    expect(text.indexOf('paradigm refactor <scope> quick')).toBeGreaterThan(0);
    expect(text.indexOf('paradigm refactor <scope> quick')).toBeLessThan(text.indexOf('paradigm refactor <scope> deep'));
    for (const s of ['paradigm refactor continue', 'paradigm refactor close', 'paradigm refactor status', '--private', '--public', 'Never commit, push, merge']) expect(text).toContain(s);
  });
});
