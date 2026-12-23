/**
 * #note-use: the record of what happened to each delivered note, and the one
 * reducer over it (Paradigm 9.0, spec F3 and F4; Loid memo 3 and 4).
 *
 * Two logs, two writers, no entry file ever rewritten:
 *   note-deliveries (machine home, with the session id)  written by the hooks
 *       at the moment a note is handed over;
 *   note-use (user home, per repo, joined by the run id, no session id)
 *       written ONLY by receipt ingest when the agent stops: one row per
 *       delivered note, `applied`, `na` or `unreported` (noteUseRows).
 *
 * What the answers are worth:
 *   na          evidence about the trigger. An agent has no reason to say it.
 *   applied     a claim: exposure. It counts toward a held-rate only when the
 *               same run's checked claims all passed.
 *   unreported  nothing.
 * None of them feeds Classroom survival: the exercise floor (decay.ts) is
 * read by nothing here and nothing here writes a certification or an exercise.
 *
 * reduceNoteUse derives `note-stats.json` (machine home) and the `quiet` list
 * the hooks skip. It runs in `paradigm reindex`, `paradigm doctor` and
 * `paradigm upkeep`, never in a hook. `quiet` is derived, written to no entry
 * file, and reversed by a ruling that resets the note:
 *   - a note that is not founder tier goes quiet after 3 `na` from 3 distinct
 *     runs with no `applied`, among its last 10 deliveries;
 *   - a `trigger_derived` note after 2 `na` with no `applied`;
 *   - a founder-tier note never goes quiet here. Otherwise an agent silences
 *     a founder's correction by answering `na` three times.
 */

import * as path from 'path';
import { pathFor, readLearningRows, type PathForOptions } from './learning-stores.js';
import { NOTE_ID, noteIndexDir, readNoteManifest, readNoteStats, type NoteStat, type NoteStats, type RunDelivery } from './note-index.js';
// Types only: receipt.ts imports this module at run time.
import type { AgentRunRow, NoteUseRow, ReceiptNote } from './receipt.js';
import { safeMkdirAt, safeRename, writeStateFile } from './safe-write.js';

export const QUIET_WINDOW = 10;
export const QUIET_NA = 3;
export const QUIET_NA_RUNS = 3;
export const QUIET_NA_DERIVED = 2;

/**
 * The note-use rows of one agent return. Every delivered note gets a row: the
 * agent's `applied` or `na`, or `unreported` when its receipt has no line for
 * it (or there was no receipt). A `note` line for an id that was not
 * delivered to this run is kept with `delivered: false` and is counted by
 * nothing. `keepReason` is false when the rows go to a repo home: a reason
 * describes a person's note.
 */
export function noteUseRows(
  delivered: readonly RunDelivery[],
  receiptNotes: readonly ReceiptNote[],
  base: { timestamp: string; run: string; agent: string },
  keepReason: boolean,
): NoteUseRow[] {
  const said = new Map(receiptNotes.map((n) => [n.id, n]));
  const rows: NoteUseRow[] = delivered.map((d) => {
    const n = said.get(d.id);
    const result = n && (n.status === 'applied' || n.status === 'na') ? n.status : 'unreported';
    return { ...base, note: d.id, note_home: d.home, result, trigger: d.kind, ...(n?.text && result !== 'unreported' && keepReason ? { reason: n.text } : {}) };
  });
  const ids = new Set(delivered.map((d) => d.id));
  for (const n of receiptNotes) {
    if (ids.has(n.id)) continue;
    rows.push({ ...base, note: n.id, result: n.status, delivered: false, ...(n.text && keepReason ? { reason: n.text } : {}) });
  }
  return rows;
}

export interface ReduceOptions extends PathForOptions {
  now?: Date;
}

interface RulingRow { type?: unknown; at?: unknown; reset_notes?: unknown }

const at = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : NaN);

/**
 * Derive note-stats.json and the quiet list from the note-use log. Writes to
 * the machine home only. Never throws: a store that cannot be read counts as
 * empty, and the previous files are left in place when a write fails.
 */
export function reduceNoteUse(rootDir: string, opts: ReduceOptions = {}): NoteStats {
  const root = path.resolve(rootDir);
  const now = opts.now ?? new Date();
  const out: NoteStats = { version: 1, built: now.toISOString(), notes: {} };
  let rows: NoteUseRow[] = [];
  const runs = new Map<string, AgentRunRow>();
  const resets = new Map<string, number>();
  try {
    rows = readLearningRows<NoteUseRow>('note-use', root, opts)
      .filter((r) => typeof r.note === 'string' && NOTE_ID.test(r.note) && r.delivered !== false)
      .sort((a, b) => (at(a.timestamp) || 0) - (at(b.timestamp) || 0));
    for (const r of readLearningRows<AgentRunRow>('agent-runs', root, opts)) {
      if (typeof r.run === 'string') runs.set(r.run, r);
    }
    // A ruling that keeps a note resets it: only rows after the ruling count.
    for (const r of readLearningRows<RulingRow>('upkeep-queue', root, opts)) {
      if (r.type !== 'ruling' || !Array.isArray(r.reset_notes)) continue;
      const when = at(r.at);
      for (const id of r.reset_notes) {
        if (typeof id === 'string' && Number.isFinite(when)) resets.set(id, Math.max(resets.get(id) ?? 0, when));
      }
    }
  } catch {
    // an unreadable home reads as no rows
  }
  const manifest = new Map((readNoteManifest(root, opts)?.notes ?? []).map((n) => [n.id, n]));
  const previous = readNoteStats(root, opts)?.notes ?? {};

  const byNote = new Map<string, NoteUseRow[]>();
  for (const r of rows) {
    const reset = resets.get(r.note);
    if (reset !== undefined && !((at(r.timestamp) || 0) > reset)) continue;
    byNote.set(r.note, [...(byNote.get(r.note) ?? []), r]);
  }
  for (const [id, list] of byNote) {
    const meta = manifest.get(id);
    const last = list.slice(-QUIET_WINDOW);
    const naRows = last.filter((r) => r.result === 'na');
    const applied10 = last.filter((r) => r.result === 'applied').length;
    const naRuns = new Set(naRows.map((r) => r.run)).size;
    let quiet = false;
    // A note the manifest does not list is never made quiet: with no row there is no tier to read, and a
    // founder note must not go quiet because a manifest was missing or stale (review I4).
    if (meta && meta.tier !== 2 && applied10 === 0) {
      quiet = meta?.derived === true ? naRows.length >= QUIET_NA_DERIVED : naRows.length >= QUIET_NA && naRuns >= QUIET_NA_RUNS;
    }
    // No held-rate is derived (Loid's 9.0 review, I3): a run's claims passing says nothing about one
    // note it applied, and `held` once counted "the file exists". Nothing orders notes by it.
    const stat: NoteStat = {
      agent: meta?.agent ?? String(list[list.length - 1].agent ?? '').replace(/^paradigm:/, ''),
      deliveries: list.length,
      applied: list.filter((r) => r.result === 'applied').length,
      na: list.filter((r) => r.result === 'na').length,
      unreported: list.filter((r) => r.result === 'unreported').length,
      na_runs: naRuns,
      ...(typeof list[list.length - 1].timestamp === 'string' ? { last_delivered: list[list.length - 1].timestamp } : {}),
      quiet,
    };
    if (quiet) {
      const before = previous[id];
      stat.quiet_since = before?.quiet && before.quiet_since ? before.quiet_since : (naRows[naRows.length - 1]?.timestamp ?? out.built);
    }
    out.notes[id] = stat;
  }

  try {
    const file = pathFor('note-stats', 'machine', root, opts);
    safeMkdirAt(path.dirname(file), { root: rootDir });
    writeStateFile(`${file}.${process.pid}.tmp`, JSON.stringify(out) + '\n', { root: rootDir });
    safeRename(`${file}.${process.pid}.tmp`, file, { root: rootDir });
    const dir = noteIndexDir(root, opts);
    safeMkdirAt(dir, { root: rootDir });
    const quiet = Object.entries(out.notes).filter(([, s]) => s.quiet).map(([id]) => id).sort();
    writeStateFile(`${path.join(dir, 'quiet')}.${process.pid}.tmp`, quiet.length > 0 ? quiet.join('\n') + '\n' : '', { root: rootDir });
    safeRename(`${path.join(dir, 'quiet')}.${process.pid}.tmp`, path.join(dir, 'quiet'), { root: rootDir });
  } catch {
    // the previous files stand
  }
  return out;
}
