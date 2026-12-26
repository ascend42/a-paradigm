/**
 * #prune-candidates: test files a person might judge removable, and why
 * (Paradigm 9.0, spec B6).
 *
 * Derived in the work map and NEVER acted on by any tool: no command, hook or
 * migration deletes a test. A candidate is a file for a person to judge. The
 * list is built so that removing every file on it at once would still leave
 * each tagged obligation with a tagged check.
 *
 * Three reasons read from the tags, and two mechanical signals:
 *
 *   - `untagged`: no valid `@covers`, no `@keeps`, nothing names it (a
 *     `.purpose`, a package script, a CI workflow), and
 *     every source file it imports belongs to a component that has a tagged
 *     check. The last rule keeps the only check on a piece of code off the
 *     list because nobody tagged it.
 *   - `duplicate`: every obligation it is tagged to has another tagged file
 *     that reaches it the same way (`via` or `behind`) and observes it in the
 *     same place (`seen`). The other file stays off the list. A file where
 *     only some tests carry a tag is held back (`partlyTagged`): its other
 *     tests would go with it.
 *   - `already-verified`: every obligation it is tagged to is one another
 *     file already verifies through the real entry.
 *   - `all-skipped` (signal): every test in the file is skipped.
 *   - `no-tests` (signal): the file sits on a test path, holds no test, and
 *     nothing imports or names it.
 *
 * A signal is what a scan of the text saw, not a verdict. Nothing here reads
 * what a test body does.
 *
 * What is held back is counted with its reason (`held`): a file something
 * names, a file that may be the only check on the code it imports,
 * a file whose imports are not known. Those are not candidates.
 *
 * scanTestSignals reads JS and TS test files only (the `test(`, `it(` and
 * `describe(` family). Other languages are counted in `notScanned`.
 *
 * Bound: one pass over the lines of each file; a line is cut at
 * TEST_SIGNAL_LINE_MAX before any pattern runs; a file over
 * TEST_SIGNAL_MAX_FILE_BYTES or a symbolic link is not read.
 */

import * as fs from 'fs';
import * as path from 'path';
import { readProjectText } from '@a-company/purpose-core';
import type { CheckFileEntry } from './check-tags.js';

export const TEST_SIGNAL_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const TEST_SIGNAL_LINE_MAX = 400;
/** Candidates kept in the map; `total` is the full count. */
export const MAP_PRUNE_CAP = 500;

const SIGNAL_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
// `it(`, `test.skip(`, `it.each([..])(`, `describe.skip(`, `xit(`; the chain is at most three words.
const SITE_RE = /^[ \t]*(x?)(test|it|describe)((?:\.[A-Za-z]{1,12}){0,3})[ \t]*[(`]/;

export interface TestFileSignal {
  /** `test(` and `it(` sites. A loop that registers several counts once. */
  tests: number;
  /** Of those, written `.skip`, `.todo`, `xit` or `xtest`. A conditional skip (`skipIf`) is not counted. */
  skipped: number;
  /** Sites written `.only`. */
  only: number;
  describes: number;
  skippedDescribes: number;
}

export interface TestSignalScan {
  /** Root-relative JS/TS test file to what the scan saw. */
  files: Record<string, TestFileSignal>;
  /** Test files in a language the scan does not read, or not readable. */
  notScanned: string[];
}

/** Count the test sites in one JS/TS file's text. Linear; never throws. */
export function readTestSignal(content: string): TestFileSignal {
  const out: TestFileSignal = { tests: 0, skipped: 0, only: 0, describes: 0, skippedDescribes: 0 };
  for (const raw of content.split('\n')) {
    if (raw.length < 3) continue;
    const m = SITE_RE.exec(raw.length > TEST_SIGNAL_LINE_MAX ? raw.slice(0, TEST_SIGNAL_LINE_MAX) : raw);
    if (!m) continue;
    const chain = m[3] ? m[3].slice(1).split('.') : [];
    const skip = m[1] === 'x' || chain.includes('skip') || chain.includes('todo');
    if (chain.includes('only')) out.only++;
    if (m[2] === 'describe') {
      out.describes++;
      if (skip) out.skippedDescribes++;
    } else {
      out.tests++;
      if (skip) out.skipped++;
    }
  }
  return out;
}

/** True when the scan saw tests and every one is skipped, by its own word or by every `describe` around it. */
export function isAllSkipped(s: TestFileSignal): boolean {
  if (s.tests === 0) return false;
  return s.skipped === s.tests || (s.describes > 0 && s.skippedDescribes === s.describes);
}

function insideRoot(rel: string): boolean {
  if (!rel || path.posix.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.includes('\\')) return false;
  return !rel.split('/').some((seg) => seg === '..' || seg === '');
}

/** Read the test sites of each JS/TS file in `testFiles` (root-relative). Never follows a symbolic link or leaves the root. */
export function scanTestSignals(rootDir: string, testFiles: readonly string[]): TestSignalScan {
  const root = path.resolve(rootDir);
  const out: TestSignalScan = { files: {}, notScanned: [] };
  for (const rel of testFiles) {
    const dot = rel.lastIndexOf('.');
    if (!insideRoot(rel) || dot <= rel.lastIndexOf('/') || !SIGNAL_EXTENSIONS.includes(rel.slice(dot).toLowerCase())) {
      out.notScanned.push(rel);
      continue;
    }
    try {
      const abs = path.join(root, rel);
      const st = fs.lstatSync(abs);
      if (!st.isFile() || st.size > TEST_SIGNAL_MAX_FILE_BYTES) {
        out.notScanned.push(rel);
        continue;
      }
      out.files[rel] = readTestSignal(readProjectText(abs, root, { maxBytes: TEST_SIGNAL_MAX_FILE_BYTES }));
    } catch {
      out.notScanned.push(rel);
    }
  }
  return out;
}

export type PruneReason = 'untagged' | 'duplicate' | 'already-verified' | 'all-skipped' | 'no-tests';

/** The two reasons that are a scan of the text and nothing more. */
export const PRUNE_SIGNALS: readonly PruneReason[] = Object.freeze(['all-skipped', 'no-tests']);

export interface PruneCandidate {
  file: string;
  reason: PruneReason;
  /** True for the mechanical signals. */
  signal: boolean;
  /** One sentence a person can act on. */
  why: string;
  /** `duplicate` and `already-verified`: the tagged files that stay. */
  twins?: string[];
  /** `untagged`: the components that own what it imports, each with a tagged check. */
  symbols?: string[];
  /**
   * The obligations this file is the only tagged check for. Always empty: a
   * file with any is not a candidate. Kept in the record so a reader does not
   * have to trust that sentence.
   */
  lost: string[];
}

export interface PruneHeld {
  /** A `.purpose` `checks` or `tests`, a package script or a CI workflow names the file. */
  named: number;
  /** It imports source owned by nothing with a tagged check: it may be the only check there. */
  onlyCheck: number;
  /** It imports no project source file the scan knows (a test that starts a process, for one). */
  noImports: number;
  /** Its imports are not known: no import scan, or a language the scan does not read. */
  importsNotKnown: number;
  /** It holds no test and another file imports it: a helper. */
  helper: number;
  /** A tagged file whose tags repeat another file's, with tests of its own that carry no tag: those would go with it. */
  partlyTagged: number;
}

export interface PruneResult {
  /** Sorted by file. At most MAP_PRUNE_CAP. */
  candidates: PruneCandidate[];
  total: number;
  byReason: Record<PruneReason, number>;
  /** Test files with no valid tag and no `@keeps`. */
  untagged: number;
  /** Untagged files left off the list, by why. */
  held: PruneHeld;
  /** Tagged files whose every test is skipped: their tags claim obligations nothing runs. Sorted. */
  taggedButSkipped: string[];
  /** Test files with a `.only` site. Sorted. */
  only: string[];
  /** Test files the signal scan did not read. */
  signalsNotScanned: number;
}

export interface PruneInput {
  testFiles: readonly string[];
  /** The validated check map's `byFile`. */
  byFile: Readonly<Record<string, CheckFileEntry>>;
  /** Obligation keys whose expectation is confirmed or a real case. */
  believed: ReadonlySet<string>;
  signals: TestSignalScan;
  /** Test files a `.purpose` names in `checks`, `tests` or `test`, or a package script or CI workflow names by file name. */
  named: ReadonlySet<string>;
  /** File to the project files it imports; null when no import scan is at hand. */
  imports: Readonly<Record<string, readonly string[]>> | null;
  /** The component(s) that own a source file, explicit or by name; empty when none does. */
  componentsOf(file: string): readonly string[];
  /** True for a file the map counts as source (not a test, not a fixture). */
  isSource(file: string): boolean;
}

/** The symbol of an obligation key (`<symbol>:<name>[ via <way-in>]`). */
export function symbolOfObligationKey(key: string): string {
  const via = key.indexOf(' via ');
  const head = via === -1 ? key : key.slice(0, via);
  const colon = head.lastIndexOf(':');
  return colon === -1 ? head : head.slice(0, colon);
}

const JUDGE = 'Candidate for a person to judge';

/** Derive the candidates. Pure: reads nothing from disk. */
export function derivePruneCandidates(input: PruneInput): PruneResult {
  const byReason: Record<PruneReason, number> = { untagged: 0, duplicate: 0, 'already-verified': 0, 'all-skipped': 0, 'no-tests': 0 };
  const held: PruneHeld = { named: 0, onlyCheck: 0, noImports: 0, importsNotKnown: 0, helper: 0, partlyTagged: 0 };
  const all: PruneCandidate[] = [];
  const taggedButSkipped: string[] = [];
  const only: string[] = [];
  let untagged = 0;

  // Who covers what, and how: the key's files with `real|behind` and where each observes it.
  const coverers = new Map<string, string[]>();
  const taggedSymbols = new Set<string>();
  for (const file of Object.keys(input.byFile).sort()) {
    for (const key of input.byFile[file].covers) {
      const list = coverers.get(key);
      if (list) list.push(file);
      else coverers.set(key, [file]);
      taggedSymbols.add(symbolOfObligationKey(key));
    }
  }
  const isBehind = (file: string, key: string): boolean => input.byFile[file]?.behind?.includes(key) ?? false;
  const signature = (file: string, key: string): string => `${isBehind(file, key) ? 'behind' : 'real'}|${input.byFile[file]?.seen?.[key] ?? ''}`;

  // Who imports a file, for the helper rule.
  let imported: Set<string> | null = null;
  if (input.imports) {
    imported = new Set();
    for (const list of Object.values(input.imports)) for (const f of list) imported.add(f);
  }

  const listed = new Set<string>();
  const add = (c: PruneCandidate): void => {
    listed.add(c.file);
    byReason[c.reason]++;
    all.push(c);
  };

  for (const file of [...input.testFiles].sort()) {
    const entry = input.byFile[file];
    const signal = input.signals.files[file];
    if (signal && signal.only > 0) only.push(file);
    const skipped = signal ? isAllSkipped(signal) : false;

    if (entry && entry.covers.length > 0) {
      if (skipped) taggedButSkipped.push(file);
      if (entry.keeps) continue;
      // Each key needs another tagged file that is not itself on the list.
      const twins = new Set<string>();
      let everyDuplicate = true;
      let everyHeld = true;
      for (const key of entry.covers) {
        const others = (coverers.get(key) ?? []).filter((g) => g !== file && !listed.has(g));
        const same = others.filter((g) => signature(g, key) === signature(file, key));
        const verifying = input.believed.has(key) ? others.filter((g) => !isBehind(g, key)) : [];
        if (same.length > 0) same.forEach((g) => twins.add(g));
        else {
          everyDuplicate = false;
          if (verifying.length > 0) verifying.forEach((g) => twins.add(g));
          else {
            everyHeld = false;
            break;
          }
        }
      }
      if (!everyHeld) continue;
      const stay = [...twins].sort();
      // Tags bound to some of the file's tests say nothing about the others: the file is not a duplicate as a whole.
      const titled = entry.tests ? new Set(Object.values(entry.tests).flat()).size : 0;
      if (signal && titled > 0 && signal.tests > titled) {
        held.partlyTagged++;
        continue;
      }
      add({
        file,
        reason: everyDuplicate ? 'duplicate' : 'already-verified',
        signal: false,
        why: everyDuplicate
          ? `${JUDGE}: every obligation it is tagged to has another tagged check that reaches it the same way and observes it in the same place (${stay.slice(0, 3).join(', ')}). Which of them stays is a person's choice.`
          : `${JUDGE}: every obligation it is tagged to is already verified through the real entry by another check (${stay.slice(0, 3).join(', ')}).`,
        twins: stay,
        lost: [],
      });
      continue;
    }
    if (entry?.keeps) continue;

    untagged++;
    if (input.named.has(file)) {
      held.named++;
      continue;
    }
    if (skipped) {
      add({
        file,
        reason: 'all-skipped',
        signal: true,
        why: `${JUDGE} (a signal from the text, not a verdict): all ${signal.tests} of its tests are written as skipped, so it checks nothing as it stands. It may be waiting on a fix.`,
        lost: [],
      });
      continue;
    }
    if (signal && signal.tests === 0 && signal.describes === 0) {
      if (!imported) held.importsNotKnown++;
      else if (imported.has(file)) held.helper++;
      else {
        add({
          file,
          reason: 'no-tests',
          signal: true,
          why: `${JUDGE} (a signal from the text, not a verdict): it sits on a test path, holds no test( or it( call, and no scanned file, package script or workflow names it. It may be a script that is run by hand and checks by its exit status.`,
          lost: [],
        });
      }
      continue;
    }
    const mine = input.imports ? input.imports[file] : undefined;
    if (!mine) {
      held.importsNotKnown++;
      continue;
    }
    const sources = mine.filter((f) => input.isSource(f));
    if (sources.length === 0) {
      held.noImports++;
      continue;
    }
    const owners = new Set<string>();
    let guarded = true;
    for (const src of sources) {
      const comps = input.componentsOf(src).filter((c) => taggedSymbols.has(c));
      if (comps.length === 0) {
        guarded = false;
        break;
      }
      comps.forEach((c) => owners.add(c));
    }
    if (!guarded) {
      held.onlyCheck++;
      continue;
    }
    const symbols = [...owners].sort();
    add({
      file,
      reason: 'untagged',
      signal: false,
      why: `${JUDGE}: it carries no @covers and no @keeps, nothing names it, and each source file it imports belongs to a component with a tagged check (${symbols.slice(0, 3).join(', ')}). Read it first: it may still hold the case worth tagging.`,
      symbols,
      lost: [],
    });
  }

  return {
    candidates: all.slice(0, MAP_PRUNE_CAP),
    total: all.length,
    byReason,
    untagged,
    held,
    taggedButSkipped,
    only,
    signalsNotScanned: input.signals.notScanned.length,
  };
}
