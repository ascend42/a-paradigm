/**
 * #situation-confirm: reading a project's situations, and the one way a
 * situation's expectation becomes believed after it was written (Paradigm
 * 9.0, spec B2).
 *
 * A situation is written `assumed` by whoever records it. Its source becomes
 * `confirmed` (a person's own words) or `real-case` (a record, task or
 * incident) only with a `ref` that names what it rests on. confirmSituation
 * sets the two keys on one situation and nothing else:
 *
 *   - the symbol is looked up in the index and must be a flow or a component
 *     declared in a `.purpose` inside the root;
 *   - the situation's siblings are read with the writer's rule
 *     (purpose-core checkSituationsForWrite): what a reader would skip or read
 *     down, the writer refuses, so a list with a malformed member is not
 *     written to until it is fixed;
 *   - the file is written through #purpose-writer and read back;
 *   - one row is appended to `.paradigm/events/situation-rulings.jsonl` (a log
 *     in the repository), and one to the ruling file in the USER home
 *     (#situation-rulings), which is the one the map believes.
 *
 * Who may call it is the caller's rule: the CLI command asks for a terminal
 * (`paradigm situation confirm`). Nothing here prompts.
 *
 * listSituations reads only.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  aggregateFromDirectory,
  symbolOfObligationKey,
  type AggregationResult,
  type MapFile,
  type SymbolEntry,
} from '@a-company/premise-core';
import {
  checkSituationsForWrite,
  describeSituationIssue,
  readSituations,
  type ExpectationSource,
  type Medium,
  type PurposeFile,
} from '@a-company/purpose-core';
import { readPurposeFile, stripSymbolPrefix, writePurposeFileAndConfirm } from './purpose-writer.js';
import { computeWorkMap } from './work-map-store.js';
import { recordSituationRuling, situationPrint } from './situation-rulings.js';
import { appendStateFile } from './safe-write.js';

/** Where rulings are recorded, relative to the root. One JSON object per line. */
export const SITUATION_RULINGS_FILE = '.paradigm/events/situation-rulings.jsonl';

const TARGET_RE = /^([#$][A-Za-z0-9][A-Za-z0-9_.\-/]{0,119})\/([a-z0-9]+(?:-[a-z0-9]+){0,15})$/;

/** `$flow/case-id` or `#component/case-id` split at the last slash; null for anything else. */
export function parseSituationTarget(text: unknown): { symbol: string; id: string } | null {
  if (typeof text !== 'string' || text.length > 200) return null;
  const m = TARGET_RE.exec(text);
  // A symbol is a name, never a path: a `..` or empty segment is not one.
  if (!m || m[1].slice(1).split('/').some((seg) => seg === '..' || seg === '.' || seg === '')) return null;
  return { symbol: m[1], id: m[2] };
}

export interface SituationRow {
  /** `$flow/id` or `#component/id`. */
  target: string;
  symbol: string;
  id: string;
  when: string;
  expect: Array<{ medium: Medium; text: string }>;
  source: ExpectationSource;
  /** What the expectation rests on. */
  ref?: string;
  /** Root-relative. */
  purposeFile: string;
}

export interface SituationList {
  situations: SituationRow[];
  counts: { total: number; confirmed: number; realCase: number; assumed: number };
  /** Values a reader skipped or read down, one line each, with the symbol and file. */
  ignored: Array<{ symbol: string; purposeFile: string; text: string }>;
}

function relTo(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/');
}

function carriesSituations(entry: SymbolEntry): boolean {
  return (entry.type === 'component' || entry.type === 'flow') && entry.declared !== false;
}

/** Every situation the project's flows and components record. Reads only. */
export async function listSituations(rootDir: string, given: { aggregation?: AggregationResult } = {}): Promise<SituationList> {
  const root = path.resolve(rootDir);
  const aggregation = given.aggregation ?? (await aggregateFromDirectory(root));
  const out: SituationList = { situations: [], counts: { total: 0, confirmed: 0, realCase: 0, assumed: 0 }, ignored: [] };
  for (const entry of aggregation.symbols) {
    if (!carriesSituations(entry)) continue;
    const read = readSituations(entry.data);
    const purposeFile = relTo(root, entry.filePath);
    for (const s of read.situations) {
      out.situations.push({ target: `${entry.symbol}/${s.id}`, symbol: entry.symbol, id: s.id, when: s.when, expect: s.expect, source: s.source, ...(s.ref ? { ref: s.ref } : {}), purposeFile });
      out.counts.total++;
      if (s.source === 'confirmed') out.counts.confirmed++;
      else if (s.source === 'real-case') out.counts.realCase++;
      else out.counts.assumed++;
    }
    for (const i of read.ignored) out.ignored.push({ symbol: entry.symbol, purposeFile, text: describeSituationIssue(i) });
  }
  out.situations.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0));
  return out;
}

export interface SituationChecks {
  /** Test files tagged to the situation through the real entry (or with no way in). */
  tagged: string[];
  /** Test files that reach it only behind its way in: they preserve, whatever the source. */
  handlerOnly: string[];
}

/** The test files tagged to one situation, from a map. */
export function checksOfSituation(map: MapFile, symbol: string, id: string): SituationChecks {
  const bare = `${symbol}:${id}`;
  const mine = (key: string): boolean => key === bare || (key.startsWith(`${bare} via `) && symbolOfObligationKey(key) === symbol);
  const collect = (from: Record<string, string[]>): string[] => {
    const set = new Set<string>();
    for (const key of Object.keys(from)) if (mine(key)) for (const f of from[key]) set.add(f);
    return [...set].sort();
  };
  const tagged = collect(map.checks.byObligation);
  return { tagged, handlerOnly: collect(map.checks.behind).filter((f) => !tagged.includes(f)) };
}

export type ConfirmResult =
  | {
      ok: true;
      target: string;
      from: ExpectationSource;
      to: ExpectationSource;
      ref: string;
      /** Root-relative. */
      purposeFile: string;
      /** True when the situation already had this source and ref: nothing was written. */
      unchanged: boolean;
      checks: SituationChecks;
    }
  | { ok: false; error: string };

/** The raw item a symbol's situations hang on, inside a parsed `.purpose`. The object is the file's own, so a change to it is written. */
function findItem(data: PurposeFile, entry: SymbolEntry): Record<string, unknown> | null {
  const bare = stripSymbolPrefix(entry.symbol);
  const sections = entry.type === 'flow' ? ['flows'] : ['components', 'features'];
  for (const section of sections) {
    const raw = (data as Record<string, unknown>)[section];
    if (!raw || typeof raw !== 'object') continue;
    if (Array.isArray(raw)) {
      for (const member of raw) {
        if (!member || typeof member !== 'object') continue;
        const m = member as Record<string, unknown>;
        const name = typeof m.id === 'string' ? m.id : typeof m.name === 'string' ? m.name : '';
        if (name && stripSymbolPrefix(name) === bare) return m;
      }
      continue;
    }
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (stripSymbolPrefix(key) === bare && value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    }
  }
  return null;
}

/**
 * Set one situation's source to `confirmed` (default) or `real-case`, with
 * the `ref` it rests on. Refuses, and writes nothing, when the target is not
 * a recorded situation, the ref is not usable, or a sibling is malformed.
 */
export async function confirmSituation(
  rootDir: string,
  targetText: string,
  opts: { ref: string; realCase?: boolean; now?: Date },
): Promise<ConfirmResult> {
  const root = path.resolve(rootDir);
  const target = parseSituationTarget(targetText);
  if (!target) return { ok: false, error: 'Name the situation as $flow/case-id or #component/case-id. Nothing was written.' };
  const to: ExpectationSource = opts.realCase ? 'real-case' : 'confirmed';

  const aggregation = await aggregateFromDirectory(root);
  const entry = aggregation.symbols.find((s) => s.symbol === target.symbol && carriesSituations(s) && s.source === 'purpose');
  if (!entry) return { ok: false, error: `${target.symbol} is not a flow or a component declared in a .purpose here. Nothing was written.` };
  let purposeFile: string;
  try {
    purposeFile = relTo(fs.realpathSync(root), fs.realpathSync(entry.filePath));
  } catch {
    return { ok: false, error: `The .purpose that declares ${target.symbol} cannot be read. Nothing was written.` };
  }
  if (purposeFile.startsWith('..') || path.isAbsolute(purposeFile)) {
    return { ok: false, error: `${target.symbol} is declared outside this project. Nothing was written.` };
  }

  let data: PurposeFile;
  try {
    data = readPurposeFile(entry.filePath);
  } catch (e) {
    return { ok: false, error: `${purposeFile} does not parse (${(e as Error).message}). Nothing was written.` };
  }
  const item = findItem(data, entry);
  const raw = item?.situations;
  if (!item || !Array.isArray(raw)) return { ok: false, error: `${target.symbol} records no situation in ${purposeFile}. Nothing was written.` };

  const before = checkSituationsForWrite({ situations: raw });
  if (!before.ok) {
    return { ok: false, error: `${target.symbol} has a situation a reader cannot use, in ${purposeFile}: ${before.errors.join('; ')}. Fix it first. Nothing was written.` };
  }
  const current = before.situations.find((s) => s.id === target.id);
  const at = raw.findIndex((m) => m && typeof m === 'object' && (m as Record<string, unknown>).id === target.id);
  if (!current || at === -1) {
    return { ok: false, error: `${target.symbol} has no situation ${target.id}. It has: ${before.situations.map((s) => s.id).join(', ') || 'none'}. Nothing was written.` };
  }

  const next = raw.slice();
  next[at] = { ...(raw[at] as Record<string, unknown>), source: to, ref: opts.ref };
  const after = checkSituationsForWrite({ situations: next });
  if (!after.ok) return { ok: false, error: `${after.errors.join('; ')}. Nothing was written.` };
  const written = after.situations[at];
  const unchanged = current.source === to && current.ref === written.ref;

  if (!unchanged) {
    item.situations = next;
    try {
      await writePurposeFileAndConfirm(
        root,
        entry.filePath,
        data,
        (parsed) => {
          const again = findItem(parsed, entry);
          const s = readSituations(again).situations.find((x) => x.id === target.id);
          return !!s && s.source === to && s.ref === written.ref;
        },
        'purpose.situation',
      );
    } catch (e) {
      return { ok: false, error: `${purposeFile} could not be written (${(e as Error).message}).` };
    }
    const row = {
      ts: (opts.now ?? new Date()).toISOString(),
      situation: `${target.symbol}/${target.id}`,
      from: current.source,
      to,
      ref: written.ref,
      purpose_file: purposeFile,
    };
    const file = path.join(root, SITUATION_RULINGS_FILE);
    appendStateFile(file, `${JSON.stringify(row)}\n`, { root });
  }
  // The ruling that COUNTS is the row in the user home (#situation-rulings): the map reads a
  // believed source with no such row as assumed. Written every time, so running the command
  // again on a situation an agent wrote `confirmed` (unchanged in the file) is how a person rules on it.
  try {
    recordSituationRuling(root, { ts: (opts.now ?? new Date()).toISOString(), situation: `${target.symbol}/${target.id}`, to, ...(written.ref ? { ref: written.ref } : {}), print: situationPrint(written) });
  } catch (e) {
    return { ok: false, error: `The ruling could not be recorded in your home (${(e as Error).message}). The map will read ${target.symbol}/${target.id} as assumed until it is.` };
  }

  // Which checks this changes: read from the tree as it now is.
  let checks: SituationChecks = { tagged: [], handlerOnly: [] };
  try {
    const fresh = await aggregateFromDirectory(root);
    checks = checksOfSituation(computeWorkMap({ rootDir: root, aggregation: fresh }, undefined, { edges: 'none' }), target.symbol, target.id);
  } catch {
    // the ruling stands; the list of checks is a convenience
  }
  return { ok: true, target: `${target.symbol}/${target.id}`, from: current.source, to, ref: written.ref ?? opts.ref, purposeFile, unchanged, checks };
}
