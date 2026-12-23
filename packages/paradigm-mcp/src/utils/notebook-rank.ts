/**
 * Notebook ranking (Paradigm 8.5.0, ledger trust and delivery, item 5).
 *
 * One rule for the order of notebook entries, used by the ranked lookup
 * `rankedNotebookEntries` (notebook-loader.ts) behind notebook search. Entries are ranked
 * by where they came from before the confidence they declare for themselves:
 * a hand-added entry's confidence is whatever its author typed, so it carries
 * no information and never orders the founder or seeded tiers.
 *
 * This module is a leaf (no import from notebook-loader) so the loader can
 * import it without a cycle. `DEFAULT_PRIOR` and `normalizeConcept` live here
 * for that reason and are re-exported from notebook-loader.
 */

import type { NotebookEntry } from '../types/notebooks.js';

/**
 * Default prior confidence: the value a missing or non-numeric `confidence`
 * reads as.
 */
export const DEFAULT_PRIOR = 0.5;

/**
 * Normalize a concept key so writes and reads compare on the same axis.
 *
 * Postflight promotion can tag entries with structured concepts like
 * `symbol:payment-form` or `#payment-form`, while query concepts arrive as
 * bare slugs (`payment-form`). Without normalization a promoted entry can
 * never be retrieved by its own query slug (the T-001 bug).
 *
 * Strips a leading `symbol:` prefix, any leading Paradigm sigil (#$^!~@&%?),
 * lowercases, and trims.
 */
export function normalizeConcept(s: string): string {
  if (!s) return '';
  let out = s.trim();
  // Strip a leading "symbol:" structured-tag prefix (case-insensitive)
  out = out.replace(/^symbol:/i, '');
  // Strip a single leading Paradigm sigil
  out = out.replace(/^[#$^!~@&%?]/, '');
  return out.trim().toLowerCase();
}

/** 2 = founder, 1 = earned, 0 = seeded. */
export type ProvenanceTier = 2 | 1 | 0;
export const TIER_FOUNDER: ProvenanceTier = 2;
export const TIER_EARNED: ProvenanceTier = 1;
export const TIER_SEEDED: ProvenanceTier = 0;

/** `provenanceTier`'s answer for an entry that must never be delivered. */
export const TIER_EXCLUDED = 'excluded' as const;
export type ProvenanceTierResult = ProvenanceTier | typeof TIER_EXCLUDED;

type ProvenanceLike = {
  provenance?: { source?: unknown; trust?: unknown; loreEntryId?: unknown; origin?: unknown } | null;
  tags?: unknown;
  concepts?: unknown;
  readFrom?: unknown;
  /** A loader tag, never stored: a human ruling row in the USER home names this project entry's journal id (notebook-loader). */
  ruled?: unknown;
};

/** `External`, `"external "` and `[external]` (a one-item YAML list) all read as external. */
function saysExternal(v: unknown): boolean {
  return v !== undefined && v !== null && String(v).trim().toLowerCase() === 'external';
}

/** Known trust values. Anything else that is set but is not a string fails closed. */
function isMalformedTrust(v: unknown): boolean {
  if (v === undefined || v === null || typeof v === 'string') return false;
  return !(Array.isArray(v) && v.length === 0);
}

/**
 * An un-promoted study-hall candidate: `source` or `trust` says `external`
 * (any case, surrounding space, or a one-item list), or `trust` is set to
 * something that is not a string. Never placed in a prompt and never ranked.
 * Works on a notebook entry or a journal entry (both carry the same
 * provenance envelope). A missing provenance is not external: the mark is
 * affirmative.
 */
export function isExternalEntry(entry: ProvenanceLike | null | undefined): boolean {
  const p = entry?.provenance;
  if (!p || typeof p !== 'object') return false;
  return saysExternal(p.source) || saysExternal(p.trust) || isMalformedTrust(p.trust);
}

/**
 * A promoted entry that began as a foraged (external) candidate: the promotion
 * writers stamp `provenance.origin: 'external'`, and entries promoted before
 * they did carry the forage skill's `source:external` tag or concept.
 */
export function hasExternalOrigin(entry: ProvenanceLike | null | undefined): boolean {
  if (saysExternal(entry?.provenance?.origin)) return true;
  const marked = (list: unknown) =>
    Array.isArray(list) && list.some(t => String(t).trim().toLowerCase() === 'source:external');
  return marked(entry?.tags) || marked(entry?.concepts);
}

export interface ProvenanceTierContext {
  /** The entry's certification reads `survived` (evidenced). Lifts the foraged-origin hold. */
  survived?: boolean;
  /** A human ruling row in the user home names this entry's journal id: what lets a PROJECT file's gated promotion rank earned. */
  ruled?: boolean;
}

/**
 * Which tier an entry's provenance earns.
 *
 * - excluded: {@link isExternalEntry}.
 * - seeded, whatever else it claims: an entry with an external origin
 *   ({@link hasExternalOrigin}) until its certification reads `survived`.
 * - A file read from the PROJECT notebook directory caps at seeded, whatever
 *   its `source`, `trust` or `loreEntryId` says: anyone who can write or merge
 *   a file there could claim any of them (review M2). One way up: a gated
 *   promotion (`lore` with an `LJ-` id) whose human ruling row is in the USER
 *   home (the loader's `ruled` tag, or `ctx.ruled`) is earned. Never founder.
 * - founder (2): `source` is `founder` or starts with `creator`, and the file
 *   was not read from the project notebook directory. Minted only by editing a
 *   file in the user's own home; no tool can set it.
 * - earned (1): `lore` whose `loreEntryId` starts with `LJ-` (a journal entry
 *   that went through the promotion gate), `transfer`, or `trust: 'certified'`
 *   outside the project directory (no notebook writer sets that trust today).
 * - seeded (0): everything else. `manual`, `bundled-canonical`,
 *   `journal-auto-promote` (a legacy rule that measured nothing), `lore` with
 *   any other id (ungated self-promotion), a missing provenance, any unknown
 *   string, and a founder or certified claim made by a project-directory file
 *   (anyone who can merge to the repo could write one).
 */
export function provenanceTier(entry: ProvenanceLike, ctx: ProvenanceTierContext = {}): ProvenanceTierResult {
  if (isExternalEntry(entry)) return TIER_EXCLUDED;
  if (hasExternalOrigin(entry) && !ctx.survived) return TIER_SEEDED;
  const p = entry?.provenance;
  const source = typeof p?.source === 'string' ? p.source : '';
  const fromProject = entry?.readFrom === 'project';
  if (fromProject) {
    const gated = source === 'lore' && typeof p?.loreEntryId === 'string' && p.loreEntryId.startsWith('LJ-');
    return gated && (ctx.ruled === true || entry?.ruled === true) ? TIER_EARNED : TIER_SEEDED;
  }
  if (source === 'founder' || source.startsWith('creator')) return TIER_FOUNDER;
  if (source === 'lore') {
    return typeof p?.loreEntryId === 'string' && p.loreEntryId.startsWith('LJ-') ? TIER_EARNED : TIER_SEEDED;
  }
  if (source === 'transfer') return TIER_EARNED;
  if (p?.trust === 'certified') return TIER_EARNED;
  return TIER_SEEDED;
}

/** An entry's confidence, or `DEFAULT_PRIOR` when it is missing or not a finite number. */
export function readConfidence(entry: { confidence?: unknown }): number {
  const c = entry?.confidence;
  return typeof c === 'number' && Number.isFinite(c) ? c : DEFAULT_PRIOR;
}

export interface RankNotebookOptions {
  /** Keep at most this many entries. Omitted or not positive: keep all. */
  limit?: number;
  /** Task concepts. Entries matching more of them rank higher within a tier. */
  concepts?: string[];
  /** Ids of entries whose certification reads `survived`. Without it, every foraged-origin entry ranks seeded. */
  survivedIds?: ReadonlySet<string>;
}

function createdMs(entry: NotebookEntry): number {
  // js-yaml turns an unquoted ISO timestamp into a Date, so accept both.
  const t = new Date(entry.created as unknown as string | Date).getTime();
  // Clamped to now: `created` orders the seeded tier, and a date in the future
  // would otherwise put an entry first for good.
  return Number.isFinite(t) ? Math.min(t, Date.now()) : 0;
}

/**
 * Rank notebook entries for delivery. Returns a new array; the input is not
 * reordered. External entries are dropped.
 *
 * Order:
 * 1. Tier: founder, then earned, then seeded.
 * 2. Within seeded: a held foraged-origin entry (certification not yet
 *    `survived`) comes after every other seeded entry, so a recent `created`
 *    or a concept match cannot carry it up.
 * 3. Count of task concepts the entry matches, highest first.
 * 4. `created`, newest first.
 * 5. `id`, ascending.
 *
 * Stored `confidence` is not a key at any step (9.0, Loid I8). Until then an
 * entry under 0.5 was placed after every other, whatever its tier, and the
 * earned tier was ordered by it: both read a number its author typed (for a
 * promoted note, the journal's own confidence_after). An old file that
 * carries the field loads and is ranked by the keys above.
 *
 * `lastAppliedAt`, `updated` and `appliedCount` are deliberately not sort keys:
 * delivery stamps all three, so using any of them would make a delivered entry
 * rank higher and be delivered again.
 */
export function rankNotebookEntries(
  entries: NotebookEntry[],
  opts: RankNotebookOptions | number = {},
): NotebookEntry[] {
  const { limit, concepts, survivedIds } = typeof opts === 'number'
    ? { limit: opts, concepts: undefined, survivedIds: undefined }
    : opts;
  const wanted = new Set((concepts ?? []).map(normalizeConcept).filter(Boolean));

  const keyed: Array<{
    entry: NotebookEntry; tier: ProvenanceTier; held: number; matched: number; created: number; id: string;
  }> = [];
  for (const entry of entries) {
    const survived = survivedIds?.has(String(entry.id)) ?? false;
    const tier = provenanceTier(entry, { survived });
    if (tier === TIER_EXCLUDED) continue;
    let matched = 0;
    if (wanted.size > 0) {
      const own = new Set((Array.isArray(entry.concepts) ? entry.concepts : []).map(c => normalizeConcept(String(c))));
      for (const c of wanted) if (own.has(c)) matched++;
    }
    keyed.push({
      entry, tier, matched,
      // Held: foraged origin, certification not yet `survived`. Always seeded tier.
      held: hasExternalOrigin(entry) && !survived ? 1 : 0,
      created: createdMs(entry),
      id: String(entry.id ?? ''),
    });
  }

  keyed.sort((a, b) =>
    b.tier - a.tier
    || a.held - b.held
    || b.matched - a.matched
    || b.created - a.created
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const ranked = keyed.map(k => k.entry);
  return typeof limit === 'number' && limit > 0 ? ranked.slice(0, limit) : ranked;
}

// ── Trigger delivery order (Paradigm 9.0, spec F2) ──

export interface TriggeredNoteKey {
  entry: NotebookEntry;
  /** Specificity of the trigger item that matched: 0 file, 1 symbol, 2 situation, 3 medium. */
  specificity: number;
}

/**
 * Order notes whose trigger matched, for one delivery. Returns a new array;
 * external entries are dropped.
 *
 * 1. Tier: founder, then earned, then seeded (`provenanceTier`; a
 *    foraged-origin entry is seeded here whatever it claims).
 * 2. Trigger specificity: file, symbol, situation, medium.
 * 3. `created`, newest first.
 * 4. `id`, ascending.
 *
 * Stored `confidence` is not a key at any step: it is what the author typed.
 * Neither are the legacy counters, nor a held-rate (removed: it measured the
 * run's claims, not the note).
 */
export function rankTriggeredNotes<T extends TriggeredNoteKey>(notes: readonly T[]): T[] {
  const keyed: Array<{ note: T; tier: ProvenanceTier; created: number; id: string }> = [];
  for (const note of notes) {
    const tier = provenanceTier(note.entry);
    if (tier === TIER_EXCLUDED) continue;
    keyed.push({
      note,
      tier,
      created: createdMs(note.entry),
      id: String(note.entry.id ?? ''),
    });
  }
  keyed.sort((a, b) =>
    b.tier - a.tier
    || a.note.specificity - b.note.specificity
    || b.created - a.created
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return keyed.map((k) => k.note);
}
