/**
 * #obligations: the countable list of what a change obliges someone to show.
 *
 * obligationsFor is the ONE function behind the ledger slice, `paradigm_ripple`,
 * the brief and the doctor row (Paradigm 9.0, spec B4; phases 3 and 4 share
 * it). It turns files or a symbol into symbols, and symbols into obligations
 * by kind (premise-core symbolObligations): a component a `round-trip`, a
 * flow its `steps` and each situation, a gate an `allowed` and a `refused`
 * case, a signal `observed`, a way in `entry`.
 *
 *   - files: each file's owning component, explicit or by name (#work-map);
 *     a test file gives the obligations its tags claim;
 *   - a component: itself, the gates and signals it names, and the flows and
 *     gates that name it, one hop;
 *   - a flow: itself, and the gates and signals among its steps;
 *   - a gate or a signal: itself.
 *
 * Each obligation has one of three states read from the check map: a check
 * that verifies is tagged to it, a check that preserves is tagged to it, or
 * no check is tagged to it (`none-tagged`). A fourth is said out loud when the
 * ledger cannot say: `unknown`, with `no-owner` (nothing owns the file) or
 * `map-not-built` (no `.paradigm/map.json`). An obligation with a way in whose
 * only checks call the handler directly is marked `through: 'handler'` and
 * preserves at most: the real entry was not exercised.
 *
 * A state is what the tags CLAIM. The list never calls anything covered, safe
 * or complete, and it does not know whether a check passes.
 *
 * Reads only. The map is loaded as it is; building one is the caller's choice
 * (`buildMap`).
 */

import * as path from 'path';
import {
  getReferencesFrom,
  getReferencesTo,
  getSymbol,
  resolveSymbol,
  symbolObligations,
  type MapFile,
  type ObligationSpec,
  type SymbolEntry,
  type WorklistItem,
} from '@a-company/premise-core';
import { isBelievedSource, readSituations, type ExpectationSource, type Medium } from '@a-company/purpose-core';
import type { ProjectContext } from './index-loader.js';
import { isTestPath } from './test-path.js';
import { loadWorkMap } from './work-map-store.js';

export type ObligationsContext = Pick<ProjectContext, 'rootDir' | 'index' | 'aggregation'>;

export type ObligationStatus = 'tagged' | 'none-tagged' | 'unknown';
export type ObligationDischarge = 'verifies' | 'preserves';
/** Why the ledger cannot say. `language-not-scanned` is part of the shared vocabulary (spec C); tags are comments, so this module never returns it. */
export type ObligationUnknownReason = 'no-owner' | 'language-not-scanned' | 'map-not-built';

export interface Obligation {
  /** `o1`..`on` within one list. */
  id: string;
  symbol: string;
  /** `round-trip`, `steps`, `allowed`, `refused`, `observed`, `entry`, or a situation id. */
  name: string;
  medium?: Medium;
  /** A situation's mediums when it has more than one expectation. */
  mediums?: Medium[];
  via?: string;
  status: ObligationStatus;
  /** When `tagged`: whether the check verifies (the situation's expectation is confirmed or a real case) or preserves. Derived, never written. */
  discharge?: ObligationDischarge;
  /** `handler`: every tagged check calls the handler behind the way in; the real entry is not exercised. */
  through?: 'handler';
  /** A situation's expectation source. */
  source?: ExpectationSource;
  /** When `unknown`. */
  reason?: ObligationUnknownReason;
  /** The test files tagged with this obligation. */
  checks: string[];
  /** The state in plain words. */
  state: string;
}

export interface ObligationSituation {
  /** `$flow/id` or `#component/id`. */
  ref: string;
  when: string;
  expect: Array<{ medium: Medium; text: string }>;
  source: ExpectationSource;
  /** Who or what the expectation rests on. */
  by?: string;
}

export interface ObligationUnknown {
  file?: string;
  symbol?: string;
  reason: ObligationUnknownReason;
  text: string;
}

export interface ObligationCounts {
  verifies: number;
  preserves: number;
  noneTagged: number;
  unknown: number;
  /** Of `preserves`: reached only behind the way in. */
  handlerOnly: number;
}

export interface ObligationList {
  /** The symbols the list was derived from, in order. */
  symbols: string[];
  /** At most `cap`; `total` and `counts` are for the whole list. */
  obligations: Obligation[];
  total: number;
  truncated?: true;
  counts: ObligationCounts;
  /** The situations of the flows and components in the list, believed sources first. At most OBLIGATION_SITUATION_CAP. */
  situations: ObligationSituation[];
  /** What the ledger could not say, one entry per file or symbol. */
  unknown: ObligationUnknown[];
  /** `built`: read from `.paradigm/map.json` (or built in memory). `absent`: no map, so no state is known. */
  map: 'built' | 'absent';
  /** Files matched to a component by name only (`derived-name`). */
  byName?: Record<string, string>;
  /** Worklist items about these symbols and files that no tag can fix (`flow-no-situation`, `refusal-no-gate`). */
  worklist?: WorklistItem[];
}

export type ObligationTarget = { files: readonly string[] } | { symbol: string };

export interface ObligationOptions {
  /** `true` builds and writes an absent map, `'memory'` builds without writing, `false` (default) reads only. */
  buildMap?: boolean | 'memory';
  /** A map the caller already has. */
  map?: MapFile | null;
  /** Owners of a file when there is no map (the 8.5 explicit rule), so the list can still be named with state `unknown`. */
  fallbackOwners?: (file: string) => readonly string[];
  cap?: number;
}

export const OBLIGATION_LIST_CAP = 40;
export const OBLIGATION_SITUATION_CAP = 10;
const WORKLIST_CAP = 10;
/** Flows and gates followed from one component. */
const HOP_CAP = 25;

/** The state of an obligation in plain words. */
export const OBLIGATION_STATE_TEXT = Object.freeze({
  verifies: 'has a check that verifies',
  preserves: 'has a check that preserves',
  handler: 'has a check that preserves, behind the way in: the real entry is not exercised',
  'none-tagged': 'has no tagged check',
  unknown: 'cannot say',
} as const);

export const NO_OWNER_TEXT = 'no ledger here: search for usages before changing exports';
export const MAP_NOT_BUILT_TEXT = 'the check map has not been built: run `paradigm reindex`';

function toRootRelative(rootDir: string, file: string): string | null {
  const rel = path.relative(path.resolve(rootDir), path.resolve(rootDir, file)).split(path.sep).join('/');
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

function declaredEntry(ctx: ObligationsContext, symbol: string): SymbolEntry | null {
  const entry = getSymbol(ctx.index, symbol);
  return entry && entry.declared !== false ? entry : null;
}

/** The symbol of an obligation key (`<symbol>:<name>[ via <way-in>]`). */
function symbolOfKey(key: string): string {
  const via = key.indexOf(' via ');
  const head = via === -1 ? key : key.slice(0, via);
  return head.slice(0, head.lastIndexOf(':'));
}

/** The symbols one symbol brings with it, itself first. */
function oneHop(ctx: ObligationsContext, entry: SymbolEntry): SymbolEntry[] {
  const out: SymbolEntry[] = [entry];
  const add = (e: SymbolEntry, types: readonly string[]): void => {
    if (e.declared !== false && types.includes(e.type) && !out.includes(e) && out.length <= HOP_CAP) out.push(e);
  };
  if (entry.type === 'component') {
    for (const e of getReferencesFrom(ctx.index, entry.symbol)) add(e, ['gate', 'signal']);
    for (const e of getReferencesTo(ctx.index, entry.symbol)) add(e, ['flow', 'gate']);
  } else if (entry.type === 'flow') {
    for (const e of getReferencesFrom(ctx.index, entry.symbol)) add(e, ['gate', 'signal']);
  }
  return out;
}

function wording(o: Pick<Obligation, 'status' | 'discharge' | 'reason' | 'through'>): string {
  if (o.status === 'tagged') return o.through === 'handler' ? OBLIGATION_STATE_TEXT.handler : OBLIGATION_STATE_TEXT[o.discharge ?? 'preserves'];
  if (o.status === 'none-tagged') return OBLIGATION_STATE_TEXT['none-tagged'];
  return `${OBLIGATION_STATE_TEXT.unknown}: ${o.reason ?? 'map-not-built'}`;
}

/**
 * The obligations of a change. `target` is the files it touches, or one
 * symbol. Never throws on a missing symbol or file: what cannot be told is
 * returned in `unknown`.
 */
export function obligationsFor(ctx: ObligationsContext, target: ObligationTarget, opts: ObligationOptions = {}): ObligationList {
  const map = opts.map !== undefined ? opts.map : loadWorkMap(ctx, { build: opts.buildMap ?? false });
  const cap = Math.max(1, Math.trunc(opts.cap ?? OBLIGATION_LIST_CAP));
  const unknown: ObligationUnknown[] = [];
  const entries: SymbolEntry[] = [];
  const byName: Record<string, string> = {};
  const targetFiles: string[] = [];
  /** Keys a test file claims: only these obligations of the symbols it names are listed. */
  let claimed: Set<string> | null = null;
  const take = (e: SymbolEntry | null): void => {
    if (e && !entries.includes(e)) entries.push(e);
  };

  if ('symbol' in target) {
    const entry = resolveSymbol(ctx.index, target.symbol).entry;
    if (!entry || entry.declared === false) {
      unknown.push({ symbol: target.symbol, reason: 'no-owner', text: 'not a declared symbol' });
    } else {
      for (const e of oneHop(ctx, entry)) take(e);
    }
  } else {
    for (const raw of target.files) {
      const file = toRootRelative(ctx.rootDir, raw);
      if (!file) continue;
      targetFiles.push(file);
      if (isTestPath(file)) {
        // The other direction of the map: what this check claims.
        if (!map) unknown.push({ file, reason: 'map-not-built', text: MAP_NOT_BUILT_TEXT });
        for (const key of map?.checks.byFile[file]?.covers ?? []) {
          (claimed ??= new Set()).add(key);
          take(declaredEntry(ctx, symbolOfKey(key)));
        }
        continue;
      }
      let owners: readonly string[] = [];
      if (map) {
        const owner = map.owners[file];
        if (owner && owner.how !== 'folder') {
          owners = [owner.symbol, ...(owner.also ?? [])];
          if (owner.how === 'derived-name') byName[file] = owner.symbol;
        }
      } else if (opts.fallbackOwners) {
        owners = opts.fallbackOwners(file);
      }
      if (owners.length === 0) {
        unknown.push(
          map || opts.fallbackOwners
            ? { file, reason: 'no-owner', text: NO_OWNER_TEXT }
            : { file, reason: 'map-not-built', text: MAP_NOT_BUILT_TEXT },
        );
        continue;
      }
      for (const symbol of owners) {
        const entry = declaredEntry(ctx, symbol);
        if (entry) for (const e of oneHop(ctx, entry)) take(e);
      }
    }
  }

  // Owners and what they name first, flows last: the nearest obligations survive a cap.
  const order = ['component', 'gate', 'signal', 'flow'];
  const sorted = entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => order.indexOf(a.e.type) - order.indexOf(b.e.type) || a.i - b.i)
    .map((x) => x.e);

  const counts: ObligationCounts = { verifies: 0, preserves: 0, noneTagged: 0, unknown: 0, handlerOnly: 0 };
  const obligations: Obligation[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const entry of sorted) {
    const specs: ObligationSpec[] = symbolObligations(entry, map?.waysIn[entry.symbol]);
    for (const spec of specs) {
      if (seen.has(spec.key) || (claimed && !claimed.has(spec.key))) continue;
      seen.add(spec.key);
      total++;
      let status: ObligationStatus;
      let discharge: ObligationDischarge | undefined;
      let through: 'handler' | undefined;
      let reason: ObligationUnknownReason | undefined;
      let checks: string[] = [];
      if (!map) {
        status = 'unknown';
        reason = 'map-not-built';
        counts.unknown++;
      } else {
        const real = map.checks.byObligation[spec.key] ?? [];
        const behind = map.checks.behind[spec.key] ?? [];
        if (real.length > 0) {
          status = 'tagged';
          checks = real;
          // believed = a `confirmed` or `real-case` source that a person's ruling backs: the map's list, never the word alone (#situation-rulings)
          discharge = spec.source && isBelievedSource(spec.source) && (map.checks.believed ?? []).includes(spec.key) ? 'verifies' : 'preserves';
          counts[discharge]++;
        } else if (behind.length > 0) {
          // The handler was called and the way in was not used: preserving at most.
          status = 'tagged';
          checks = behind;
          discharge = 'preserves';
          through = 'handler';
          counts.preserves++;
          counts.handlerOnly++;
        } else {
          status = 'none-tagged';
          counts.noneTagged++;
        }
      }
      if (obligations.length >= cap) continue;
      const state = wording({ status, discharge, reason, through });
      obligations.push({
        id: `o${obligations.length + 1}`,
        symbol: spec.symbol,
        name: spec.name,
        ...(spec.medium ? { medium: spec.medium } : {}),
        ...(spec.mediums ? { mediums: spec.mediums } : {}),
        ...(spec.via ? { via: spec.via } : {}),
        status,
        ...(discharge ? { discharge } : {}),
        ...(through ? { through } : {}),
        ...(spec.source ? { source: spec.source } : {}),
        ...(reason ? { reason } : {}),
        checks,
        state,
      });
    }
  }
  if (!map && total > 0 && !unknown.some((u) => u.reason === 'map-not-built')) {
    unknown.push({ reason: 'map-not-built', text: MAP_NOT_BUILT_TEXT });
  }

  const situations: ObligationSituation[] = [];
  for (const entry of sorted) {
    if (entry.type !== 'component' && entry.type !== 'flow') continue;
    for (const s of readSituations(entry.data).situations) {
      situations.push({ ref: `${entry.symbol}/${s.id}`, when: s.when, expect: s.expect, source: s.source, ...(s.ref ? { by: s.ref } : {}) });
    }
  }
  const rank = (s: ObligationSituation): number => (s.source === 'confirmed' ? 0 : s.source === 'real-case' ? 1 : 2);
  situations.sort((a, b) => rank(a) - rank(b));

  // What no tag can fix, for the symbols and files of this change.
  const inPlay = new Set(sorted.map((e) => e.symbol));
  const worklist = (map?.worklist ?? [])
    .filter((item) => inPlay.has(item.target) || (item.file !== undefined && targetFiles.includes(item.file)))
    .slice(0, WORKLIST_CAP);

  return {
    symbols: sorted.map((e) => e.symbol),
    obligations,
    total,
    ...(total > obligations.length ? { truncated: true as const } : {}),
    counts,
    situations: situations.slice(0, OBLIGATION_SITUATION_CAP),
    unknown,
    map: map ? 'built' : 'absent',
    ...(Object.keys(byName).length > 0 ? { byName } : {}),
    ...(worklist.length > 0 ? { worklist } : {}),
  };
}

/** The word shown for an obligation's state: `verifies`, `preserves`, `preserves (handler only)`, `none-tagged`, or `unknown (<reason>)`. */
export function obligationWord(o: Pick<Obligation, 'status' | 'discharge' | 'reason' | 'through'>): string {
  if (o.status === 'tagged') return o.through === 'handler' ? 'preserves (handler only)' : o.discharge ?? 'preserves';
  if (o.status === 'none-tagged') return 'none-tagged';
  return `unknown (${o.reason ?? 'map-not-built'})`;
}

/** `verifies 1, preserves 2, none-tagged 5`, with `unknown N` and the handler-only share only when there is any. */
export function obligationCountsText(counts: ObligationCounts): string {
  return (
    `verifies ${counts.verifies}, preserves ${counts.preserves}` +
    (counts.handlerOnly > 0 ? ` (${counts.handlerOnly} handler only)` : '') +
    `, none-tagged ${counts.noneTagged}` +
    (counts.unknown > 0 ? `, unknown ${counts.unknown}` : '')
  );
}

/** One obligation as a line: `o2 $flow:case via http:PUT /x (record, message) verifies: tests/x.test.ts`. */
export function obligationLine(o: Obligation, opts: { checks?: boolean } = {}): string {
  const mediums = o.mediums ?? (o.medium ? [o.medium] : []);
  return (
    `${o.id} ${o.symbol}:${o.name}` +
    (o.via ? ` via ${o.via}` : '') +
    (mediums.length > 0 ? ` (${mediums.join(', ')})` : '') +
    ` ${obligationWord(o)}` +
    (opts.checks !== false && o.checks.length > 0 ? `: ${o.checks.slice(0, 3).join(', ')}${o.checks.length > 3 ? ` (+${o.checks.length - 3} more)` : ''}` : '')
  );
}

/** The list as text, for a terminal or a report: a count line, one line per obligation, then what could not be said. */
export function formatObligationList(list: ObligationList, label: string): string[] {
  const lines = [`Obligations for ${label}: ${list.total} (${obligationCountsText(list.counts)})`];
  for (const o of list.obligations) lines.push(` ${obligationLine(o)}`);
  if (list.truncated) lines.push(` (+${list.total - list.obligations.length} more)`);
  for (const u of list.unknown) lines.push(` unknown (${u.reason})${u.file ? ` ${u.file}` : u.symbol ? ` ${u.symbol}` : ''}: ${u.text}`);
  for (const w of list.worklist ?? []) lines.push(` worklist ${w.kind} ${w.target}: ${w.why}`);
  return lines;
}
