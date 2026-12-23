/**
 * #refactor-vocabulary: the words `paradigm refactor` understands (Paradigm
 * 9.0, spec R2). One registry, read by the command's parser, its help text
 * and the skill that launches it, so there is no second copy to drift.
 *
 * A call is at most one scope word (or a path, or a symbol) and at most one
 * depth word, in either order: "refactor deep tests", "refactor tests deep"
 * and "refactor tests --deep" are the same call. Adding a word is one entry
 * here.
 *
 * `runs` says what this version executes. Every word here runs; `home deep`
 * and the reserved words are named so nothing else takes them.
 */

import * as fs from 'fs';
import * as path from 'path';

export type RefactorScopeWord = 'project' | 'ledger' | 'tests' | 'docs' | 'agents' | 'home';
export type RefactorDepth = 'quick' | 'default' | 'deep';

export interface VocabularyWord {
  word: string;
  /** One line a person reads in the help. */
  meaning: string;
  /** Whether this version runs it. */
  runs: boolean;
  /** Other spellings: a flag, an alias. */
  also?: string[];
}

export const SCOPE_WORDS: readonly (VocabularyWord & { word: RefactorScopeWord })[] = Object.freeze([
  { word: 'project', meaning: 'everything below except home (the default)', runs: true },
  { word: 'ledger', meaning: 'symbols and .purpose: ownership both ways, description size, flows and situations, ways in', runs: true },
  { word: 'tests', meaning: 'the checks: the tag, what each discharges, verifies against preserves, prune candidates, what is not run', runs: true },
  { word: 'docs', meaning: 'docs and generated instructions: names of things that no longer exist, always-loaded size', runs: true },
  { word: 'agents', meaning: 'agent definitions in the repository, project notes, their triggers and record of use', runs: true },
  { word: 'home', meaning: 'the user home (agents, notebooks, habits): `paradigm migrate --home`, a dry run unless --apply; never implied by project', runs: true },
]);

/** A path (`packages/x`) or a symbol (`#component`, `$flow`) narrows the same passes to that area. */
export const SCOPE_OTHER: readonly VocabularyWord[] = Object.freeze([
  { word: '<path>', meaning: 'the same passes, for the files under that path and the symbols there', runs: true },
  { word: '<#symbol>', meaning: 'the same passes, for that symbol, what it names one hop away, and the files they own', runs: true },
]);

export const DEPTH_WORDS: readonly (VocabularyWord & { word: RefactorDepth })[] = Object.freeze([
  { word: 'quick', meaning: 'the mechanical assessment, printed. Reads only; no model; seconds', runs: true, also: ['--quick', '--plan'] },
  { word: 'default', meaning: 'migrate on a branch, the assessment, the report file and the worklist, then close (when no depth word is given)', runs: true },
  { word: 'deep', meaning: 'the default, then work orders for the team to assess by medium and to work a bounded batch of the worklist; your session launches the agents', runs: true, also: ['--deep'] },
]);

/** Words that are neither a scope nor a depth. */
export const OTHER_WORDS: readonly VocabularyWord[] = Object.freeze([
  { word: 'status', meaning: 'the change against the first statement and where the run stopped. Reads only', runs: true },
  { word: 'continue', meaning: 'resume at the recorded stage; after a hand-out, read the receipts and move on', runs: true },
  { word: 'close', meaning: 'the closing statement and one lore entry, in the home chosen at the start', runs: true },
]);

/** Named so they are not taken; not built. */
export const RESERVED_WORDS: readonly string[] = Object.freeze(['security', 'ui', 'since']);

export type RefactorScope =
  | { kind: RefactorScopeWord }
  | { kind: 'path'; path: string }
  | { kind: 'symbol'; symbol: string };

export type ParsedRefactorWords =
  | { ok: true; scope: RefactorScope; depth: RefactorDepth }
  | { ok: true; other: string }
  | { ok: false; error: string };

export interface RefactorFlags {
  quick?: boolean;
  plan?: boolean;
  deep?: boolean;
}

const SYMBOL_RE = /^[#$^!~][A-Za-z0-9][A-Za-z0-9_.\-/]{0,119}$/;
const WORD_MAX = 400;

function pathExists(rootDir: string, word: string): boolean {
  const abs = path.resolve(rootDir, word);
  const rel = path.relative(path.resolve(rootDir), abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  try {
    fs.lstatSync(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read the words after `paradigm refactor`. Order does not matter. A word
 * that is not in the registry is a symbol when it starts with a symbol
 * prefix, a path when it names something under the root, and an error
 * otherwise. Never throws; an error is one plain line.
 */
export function parseRefactorWords(words: readonly unknown[], flags: RefactorFlags = {}, rootDir: string = process.cwd()): ParsedRefactorWords {
  let scope: RefactorScope | null = null;
  let depth: RefactorDepth | null = null;
  let other: string | null = null;
  const setDepth = (d: RefactorDepth): string | null => {
    if (depth && depth !== d) return `Two depths were given (${depth} and ${d}). Give one of: ${DEPTH_WORDS.map((w) => w.word).join(', ')}.`;
    depth = d;
    return null;
  };
  const setScope = (next: RefactorScope, shown: string): string | null => {
    if (scope) return `Two scopes were given (${scope.kind === 'path' ? scope.path : scope.kind === 'symbol' ? scope.symbol : scope.kind} and ${shown}). Give one.`;
    scope = next;
    return null;
  };
  if (flags.quick || flags.plan) depth = 'quick';
  if (flags.deep) {
    const e = setDepth('deep');
    if (e) return { ok: false, error: e };
  }
  for (const raw of words) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > WORD_MAX || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(raw)) {
      return { ok: false, error: 'A word is empty, too long or holds a character that cannot be seen.' };
    }
    const word = raw.trim();
    const lower = word.toLowerCase();
    let error: string | null = null;
    if (DEPTH_WORDS.some((w) => w.word === lower)) error = setDepth(lower as RefactorDepth);
    else if (SCOPE_WORDS.some((w) => w.word === lower) && !(lower !== word && pathExists(rootDir, word))) error = setScope({ kind: lower as RefactorScopeWord }, lower);
    else if (OTHER_WORDS.some((w) => w.word === lower)) {
      if (other) return { ok: false, error: `Give one of ${OTHER_WORDS.map((w) => w.word).join(', ')}, not two.` };
      other = lower;
    } else if (RESERVED_WORDS.includes(lower)) return { ok: false, error: `\`${lower}\` is a reserved word: it is named so nothing else takes it, and it is not built.` };
    else if (SYMBOL_RE.test(word)) error = setScope({ kind: 'symbol', symbol: word }, word);
    else if (/^[#$^!~]/.test(word)) return { ok: false, error: `${word.slice(0, 80)} is not a symbol name.` };
    else if (pathExists(rootDir, word)) error = setScope({ kind: 'path', path: word }, word);
    else {
      return {
        ok: false,
        error: `\`${word.slice(0, 80)}\` is not a scope word (${SCOPE_WORDS.map((w) => w.word).join(', ')}), a depth word (${DEPTH_WORDS.map((w) => w.word).join(', ')}), a symbol or a path in this project.`,
      };
    }
    if (error) return { ok: false, error };
  }
  if (other) {
    if (scope || depth) return { ok: false, error: `\`${other}\` takes no scope or depth word.` };
    return { ok: true, other };
  }
  return { ok: true, scope: scope ?? { kind: 'project' }, depth: depth ?? 'default' };
}

/** The vocabulary as help text: scope words, depth words, the others. */
export function vocabularyHelp(): string[] {
  const line = (w: VocabularyWord): string => `  ${w.word.padEnd(10)} ${w.meaning}${w.also ? ` (${w.also.join(', ')})` : ''}${w.runs ? '' : '  [not in this version]'}`;
  return [
    'Scope (what; one, or none for project):',
    ...SCOPE_WORDS.map(line),
    ...SCOPE_OTHER.map(line),
    'Depth (how deep; one, or none for the default):',
    ...DEPTH_WORDS.map(line),
    'Other:',
    ...OTHER_WORDS.map(line),
    `Reserved: ${RESERVED_WORDS.join(', ')}`,
  ];
}
