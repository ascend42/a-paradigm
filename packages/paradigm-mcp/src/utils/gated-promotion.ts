/**
 * #gated-promotion: the one way a journal entry becomes an earned note
 * (TD-2026-06-25-044; Paradigm 9.0, spec F1 and F6).
 *
 * A person rules on ONE journal entry at a terminal (`paradigm classroom rule`,
 * #human-ruling). `paradigm_classroom` op `promote` then calls
 * gatedPromoteJournalEntry, which refuses without that recorded ruling. There
 * is no other promotion: the 8.x automatic path (a journal entry promoted on
 * its own `confidence_after`) is removed, so the earned tier has a person
 * behind every entry in it.
 *
 * The note is written through the validating writer (#note-triggers,
 * writeNote), like every other note. A promotion may name a trigger; each item
 * is checked against this repository and a trigger that matches nothing
 * refuses the promotion, having written nothing. Without a trigger the note is
 * written untriggered: found by search, never handed to an agent until a
 * person adds a trigger with `paradigm notebook trigger <agent> <id>
 * --trigger <kind:value>` (`paradigm upkeep` rules on proposals; it adds no
 * trigger to an untriggered note).
 *
 * What it writes, in order: the notebook entry (provenance `source: 'lore'`
 * with the journal id as `loreEntryId`, which is what ranks it earned), the
 * derived lesson evidence on that entry, one `pending` certification stamped
 * `peer` or `quorum`, and `promoted_to_notebook` on the journal entry.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { EvidenceStrength, NotebookEntry } from '../types/notebooks.js';
import type { HomeSource } from '../types/knowledge-streams.js';
import { appendClassroomCertification } from './field-failures.js';
import { findHumanRuling, missingRulingMessage, refinedFormSha } from './human-ruling.js';
import { loadJournalEntries } from './journal-loader.js';
import { promotionHomeOf, type LearningHome } from './learning-stores.js';
import { deriveLessonEvidence, evidenceStrength, ledgerEvidenceResolver } from './lesson-evidence.js';
import { log } from './mcp-logger.js';
import { NoteWriteError, writeNote, type WriteNoteEnv } from './note-triggers.js';
import { hasExternalOrigin, isExternalEntry, normalizeConcept } from './notebook-rank.js';
import { writeStateFile } from './safe-write.js';

/**
 * Provenance of a notebook entry promoted from a journal entry. A promoted
 * entry is `source: 'lore'`; when the journal entry was external (a foraged
 * candidate) the origin survives promotion as `origin: 'external'` plus its
 * `sourceSet`. Never `trust: 'external'`, which would exclude the promoted
 * entry from every prompt. `provenanceTier` holds such an entry in the seeded
 * tier until its certification reads `survived`.
 */
function promotedProvenance(
  entry: { id: string; tags?: string[]; provenance?: { source?: string; trust?: string; sourceSet?: string[] } },
  agentId: string,
): NotebookEntry['provenance'] {
  const sourceSet = Array.isArray(entry.provenance?.sourceSet)
    ? entry.provenance.sourceSet.filter((s): s is string => typeof s === 'string')
    : [];
  return {
    source: 'lore',
    loreEntryId: entry.id,
    createdBy: agentId,
    ...(isExternalEntry(entry) || hasExternalOrigin(entry) ? { origin: 'external' as const } : {}),
    ...(sourceSet.length > 0 ? { sourceSet } : {}),
  };
}

/**
 * F6: check the journal's evidence against the ledgers FOR the notebook entry
 * it becomes (probe runs and scenarios must be about this entry). Returns what
 * is stored on the entry, only {ref, kind} plus the DERIVED verdict (none for
 * a source citation), and the evidence strength. The author's verdict is never
 * copied; rows that do not resolve are dropped. Reads only: the stored part is
 * handed to the note writer, which writes the file ONCE (review N8; this used
 * to rewrite the file after the writer had written it).
 */
function derivedEvidence(
  rootDir: string,
  nbEntry: NotebookEntry,
  evidence: unknown,
): { strength: EvidenceStrength; stored: ReturnType<typeof deriveLessonEvidence> } {
  const resolve = ledgerEvidenceResolver(rootDir, {
    entryId: nbEntry.id,
    symbols: [...(nbEntry.concepts ?? []), ...(nbEntry.tags ?? [])],
  });
  return { strength: evidenceStrength(evidence, resolve), stored: deriveLessonEvidence(evidence, resolve) };
}

/**
 * Mark a journal entry as promoted: the YAML file in
 * ~/.paradigm/agents/<agent>/journal/ that holds `journalId` gets
 * `promoted_to_notebook: "<notebookId>"` set or appended. Every other line of
 * the file is kept. Non-fatal on failure.
 */
function markJournalPromoted(agentId: string, journalId: string, notebookId: string): void {
  try {
    const journalDir = path.join(os.homedir(), '.paradigm', 'agents', agentId, 'journal');
    if (fs.existsSync(journalDir)) {
      const files = fs.readdirSync(journalDir).filter(f => f.endsWith('.yaml'));
      for (const file of files) {
        const filePath = path.join(journalDir, file);
        const content = fs.readFileSync(filePath, 'utf8');
        if (content.includes(journalId)) {
          const updated = content.replace(
            /promoted_to_notebook:.*$/m,
            `promoted_to_notebook: "${notebookId}"`
          );
          if (updated === content) {
            // Field didn't exist — append it
            const lines = content.trimEnd().split('\n');
            lines.push(`promoted_to_notebook: "${notebookId}"`);
            writeStateFile(filePath, lines.join('\n') + '\n');
          } else {
            writeStateFile(filePath, updated);
          }
          break;
        }
      }
    }
  } catch {
    // Marking promoted is non-fatal
  }
}

export interface GatedPromotionOptions {
  certifiedBy?: 'peer' | 'quorum';
  refinedForm?: string;
  /** S3: the home the human picked at sign-off (a flip). Recorded as explicit. */
  home?: LearningHome;
  /** S3: the human saw the home at sign-off and kept it. Recorded as explicit. */
  homeConfirmed?: boolean;
  /**
   * When to hand the note over: a list of trigger items (`kind:value` strings
   * or one-key objects). Validated by the writer. Absent: the note is written
   * untriggered.
   */
  trigger?: unknown;
  /** The project's files and symbol index, which a trigger is checked against. Needed only with `trigger`. */
  env?: Pick<WriteNoteEnv, 'files' | 'index'>;
}

export interface GatedPromotionResult {
  promoted: boolean;
  journalId: string;
  notebookId?: string;
  reason?: string;
  /** Set with `promoted: false` when the caller must do something else first (a missing human ruling, a refused trigger). */
  error?: string;
  home?: LearningHome;
  home_source?: HomeSource;
  evidenceStrength?: EvidenceStrength;
  /** Evidence that points the wrong way: confounded-only / contradicted. */
  warnings?: string[];
  /** Info, not a warning: evidence absent (none) or citations only (cited). */
  notes?: string[];
  /** What the writer said about the trigger: one line per item, or that the note is untriggered. */
  trigger?: string[];
  /** True when the note has a trigger and can be handed to its agent. False: search only. */
  delivered?: boolean;
  /** Present when `delivered` is false: what to do so the note is handed over. */
  deliveryNotice?: string;
}

/** What the result says when a promoted note has no trigger. */
export const UNTRIGGERED_PROMOTION_NOTICE =
  'The note has no trigger, so it will not be delivered to any agent: it is found by search only. ' +
  'Add one with `paradigm notebook trigger <agent> <id> --trigger <kind:value>`: it checks the trigger against this repository and refuses one that matches nothing.';

/** An index that holds no symbol: enough for an untriggered write, and it refuses every `symbol` trigger. */
const EMPTY_INDEX = { bySymbol: new Map() } as unknown as WriteNoteEnv['index'];

/**
 * Promote a SINGLE journal entry by id, under a recorded human ruling.
 *
 * Checkable lessons (advisory): the entry's `evidence` is checked against the
 * ledgers for the notebook entry it becomes (evidenceStrength, ruling 5).
 * `confounded-only` or `contradicted` adds a WARNING to the result and the log;
 * `none` or `cited` adds an info NOTE (debug log). It never refuses. The human
 * ruling stays the gate. The notebook entry stores only {ref, kind} plus the
 * derived verdict (F6).
 */
export function gatedPromoteJournalEntry(
  rootDir: string,
  agentId: string,
  journalId: string,
  opts: GatedPromotionOptions = {},
): GatedPromotionResult {
  // Load all of the agent's journal entries (all triggers) and find the target.
  const journal = loadJournalEntries(agentId, { limit: 500 }) as Array<{
    id: string;
    insight: string;
    confidence_after?: number;
    promoted_to_notebook?: string;
    pattern?: { id: string; applies_when: string; correct_approach: string };
    tags?: string[];
    transferable?: boolean;
    home?: LearningHome;
    home_source?: HomeSource;
    cue?: string;
    evidence?: unknown;
    provenance?: { source?: string; trust?: string; sourceSet?: string[] };
  }>;

  const entry = journal.find(e => e.id === journalId);
  if (!entry) {
    return { promoted: false, journalId, reason: 'not found' };
  }
  if (entry.promoted_to_notebook) {
    return {
      promoted: false,
      journalId,
      notebookId: entry.promoted_to_notebook,
      reason: 'already promoted',
    };
  }

  // The gate, in code: a person ruled on THIS entry at a terminal (#human-ruling).
  // Without the recorded ruling nothing is written: no notebook entry, no
  // certification, no mark on the journal.
  const ruling = findHumanRuling(rootDir, agentId, journalId);
  if (!ruling) {
    log.component('#gated-promotion').warn('gated promotion refused: no human ruling', { agentId, journalId });
    return { promoted: false, journalId, reason: 'no human ruling', error: missingRulingMessage(agentId, journalId) };
  }
  // A refined form is stored only when it is the text the person was shown when they ruled
  // (ruling.refinedSha). A ruling that allowed "a reworded form" without seeing one allows none.
  if (opts.refinedForm && !(ruling.allowRefined && ruling.refinedSha === refinedFormSha(opts.refinedForm))) {
    return {
      promoted: false,
      journalId,
      reason: 'ruling does not allow a refined form',
      error:
        (ruling.allowRefined && ruling.refinedSha
          ? `The ruling for ${agentId} / ${journalId} covers a different refined text than the one given here. `
          : `The ruling for ${agentId} / ${journalId} covers the journal entry's own text. `) +
        'To store a refined form, the person reads that exact text and rules on it at a terminal: ' +
        `paradigm classroom rule ${agentId} ${journalId} --allow-refined --refined "<the refined text>"`,
    };
  }

  const concepts = (entry.tags || [entry.pattern?.id || 'learned-pattern'])
    .map(normalizeConcept)
    .filter(Boolean);

  // Scoped learning: the promotion carries the journal's home (transferable:false → repo),
  // unless the human flipped it at sign-off (S3). A flip or a confirm is explicit.
  const home = opts.home ?? promotionHomeOf(entry);
  const homeSource: HomeSource = opts.home !== undefined || opts.homeConfirmed || entry.home_source === 'explicit'
    ? 'explicit'
    : 'inferred';

  const hasTrigger = opts.trigger !== undefined && opts.trigger !== null
    && !(Array.isArray(opts.trigger) && opts.trigger.length === 0);
  let written: ReturnType<typeof writeNote>;
  let strength: EvidenceStrength = 'none';
  try {
    written = writeNote({
      agentId,
      context: entry.pattern?.applies_when || entry.insight.slice(0, 80),
      // A gated sign-off may supply a refined form of the snippet; else the
      // pattern's correct approach, else the raw insight.
      snippet: opts.refinedForm || entry.pattern?.correct_approach || entry.insight,
      // The journal's confidence_after is the number the agent gave itself: it is not copied into the note (Loid I8).
      concepts,
      tags: entry.tags ?? [],
      provenance: promotedProvenance(entry, agentId),
      scope: home === 'user' ? 'global' : 'project',
      home_source: homeSource,
      ...(typeof entry.cue === 'string' ? { cue: entry.cue } : {}),
      ...(hasTrigger ? { trigger: opts.trigger } : {}),
      // The derived evidence needs the entry's id, which the writer decides: computed inside its one write.
      derive: (nb) => {
        const d = derivedEvidence(rootDir, nb, entry.evidence);
        strength = d.strength;
        return d.stored ? { evidence: d.stored } : undefined;
      },
    }, { rootDir, files: opts.env?.files ?? [], index: opts.env?.index ?? EMPTY_INDEX });
  } catch (err) {
    if (!(err instanceof NoteWriteError)) throw err;
    // The writer refused (a trigger item that matches nothing, a context line
    // over the limit). Nothing was written: no entry, no certification, no mark.
    return {
      promoted: false,
      journalId,
      reason: 'the note writer refused the note',
      error: `${err.message}. Correct the trigger and promote again, or promote without a trigger.`,
      trigger: err.lines,
    };
  }
  const nbEntry = written.entry;

  // Advisory evidence check (Loid): verdicts come from the ledgers, never from
  // the author, and probe runs / scenarios must be about THIS entry. Weak
  // evidence warns; it does not block the human's ruling. Absent or cited-only
  // evidence is the common legacy case, so it is an info note at debug, not a
  // warning (Judge I6): only evidence that points the WRONG way warns.
  const warnings: string[] = [];
  const notes: string[] = [];
  if (strength === 'none') {
    notes.push('lesson has no ledger-backed evidence: no evidence ref resolves to a scenario outcome, probe run, field failure or source');
  } else if (strength === 'cited') {
    notes.push('lesson evidence is citations only: its sources exist, but no ref resolves to an outcome that shows the lesson helped');
  } else if (strength === 'confounded-only') {
    warnings.push('lesson evidence is confounded only: every derived outcome is a confounded field failure, so no single lesson was shown to help or hurt');
  } else if (strength === 'contradicted') {
    warnings.push('lesson evidence is contradicted: the ledgers derive only hurt / no-effect outcomes for it, none that helped');
  }
  const evidenceLog = { agentId, journalId: entry.id, notebookId: nbEntry.id, evidenceStrength: strength };
  if (warnings.length > 0) {
    log.component('#gated-promotion').warn('gated promotion with weak lesson evidence', evidenceLog);
  } else if (strength === 'none' || strength === 'cited') {
    log.component('#gated-promotion').debug('gated promotion without outcome evidence', evidenceLog);
  }

  // Write a `pending` certification — peer/quorum certified. A later probe run
  // binds its outcome to `overturned` or `survived`.
  try {
    appendClassroomCertification(rootDir, {
      home,
      ts: new Date().toISOString(),
      agent: agentId,
      entryId: nbEntry.id,
      concepts,
      certifiedBy: opts.certifiedBy ?? 'peer',
      outcome: 'pending',
    });
  } catch { /* non-fatal — certification is an instrument, never blocks promotion */ }

  markJournalPromoted(agentId, entry.id, nbEntry.id);

  return {
    promoted: true,
    journalId,
    notebookId: nbEntry.id,
    home,
    home_source: homeSource,
    evidenceStrength: strength,
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    trigger: written.lines,
    delivered: written.trigger !== null,
    ...(written.trigger === null ? { deliveryNotice: UNTRIGGERED_PROMOTION_NOTICE } : {}),
  };
}
