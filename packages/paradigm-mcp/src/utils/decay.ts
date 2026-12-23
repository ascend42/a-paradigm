/**
 * The Classroom survival sweep (TD-2026-06-19-007, Phase 2; gated by
 * TD-2026-07-01-401 / T-2026-11-03-001).
 *
 * THE ONE PRINCIPLE (docs/specs/classroom-falsifiable-loop.md): wall-clock time
 * must never MINT evidence. For EVERY `pending` cert, whatever its age, the
 * sweep asks surviveCertification, which flips it ONLY if the exercises ledger
 * clears the floor (>= K_MIN_EXERCISE exercises AND >= MIN_ADVERSARIAL_PROBES
 * probes) and no attributable break landed at/after the cert. Survival never
 * waits on the clock. A cert aged past the SURVIVAL WINDOW that did not survive
 * is counted `unproven` (derived at read time, never written): the window is
 * only a label.
 *
 * Paradigm 9.0: the sweep writes the certification ledger only. It never opens
 * a notebook entry. The 8.x "unused decay" (an entry's stored confidence
 * lowered for silence) is removed: use is recorded in the note-use log and any
 * decay is a derived number (spec F3).
 *
 * Callers: `paradigm upkeep` (a person starts it) and the end of
 * recordProbeRun (#probe-runs). ALL I/O best-effort.
 */

import { log } from './mcp-logger.js';
import { SURVIVAL_WINDOW_DAYS as SHARED_SURVIVAL_WINDOW_DAYS } from '@a-company/premise-core';
import {
  readClassroomCertifications,
  surviveCertification,
} from './field-failures.js';

/**
 * A pending cert older than this (days) that has not survived reads `unproven`.
 * A label only: survival is offered to every pending cert at every pass.
 * Exported for read-time derivation.
 */
export const SURVIVAL_WINDOW_DAYS = SHARED_SURVIVAL_WINDOW_DAYS;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** certsUnproven from the previous pass per root (process lifetime): log the delta, not the count. */
const lastUnprovenByRoot = new Map<string, number>();

/**
 * Ruling 6: the log level of a sweep's summary. `info` only when the pass
 * did something or the unproven count moved since the previous pass over the
 * same root; `debug` when the only news is the same unproven count again;
 * `none` when there is nothing to say. Pure.
 */
export function survivalSweepLogLevel(
  result: SurvivalSweepResult,
  prevUnproven: number | undefined,
): 'info' | 'debug' | 'none' {
  const delta = result.certsUnproven - (prevUnproven ?? 0);
  if (result.certsSurvived > 0 || delta !== 0) return 'info';
  return result.certsUnproven > 0 ? 'debug' : 'none';
}

export interface SurvivalSweepResult {
  /** Pending certs flipped to `survived` this pass (exercise floor cleared). */
  certsSurvived: number;
  /**
   * Aged pending certs left pending because their exercise evidence misses the
   * floor — `unproven` at read time. Not written; reported so a dead loop is
   * visibly different from a healthy one.
   */
  certsUnproven: number;
}

export interface SurvivalSweepOptions {
  /** Override the survival window (days). Test seam. */
  survivalWindowDays?: number;
  /** Override "now" (ms). Test seam — lets a fixture age data deterministically. */
  now?: number;
}

/** Age in days between an ISO timestamp and `now`, or null if unparseable. */
function ageInDays(iso: string | undefined, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (now - t) / MS_PER_DAY;
}

/**
 * Run the survival sweep over a project root.
 *
 * Best-effort: any error is logged and swallowed; the summary reflects only the
 * work that succeeded.
 */
export function runSurvivalSweep(rootDir: string, opts: SurvivalSweepOptions = {}): SurvivalSweepResult {
  const result: SurvivalSweepResult = { certsSurvived: 0, certsUnproven: 0 };

  const now = opts.now ?? Date.now();
  const survivalWindow = opts.survivalWindowDays ?? SURVIVAL_WINDOW_DAYS;

  try {
    const certs = readClassroomCertifications(rootDir);

    // Every pending cert is offered to surviveCertification, whatever its age:
    // survival is minted by exercise evidence, so it must not WAIT on the clock
    // either (F2). surviveCertification is the gate and owns the break rule (an
    // ATTRIBUTABLE failure at/after the cert's ts blocks; an older break, which
    // already overturned an earlier cert of the same entry, does not), so there
    // is no separate broken-entry pre-filter here (F8). The window only LABELS
    // an aged cert that did not survive as `unproven`.
    //
    // Each DISTINCT entry is offered at most once per pass: surviveCertification
    // considers only the first pending row for an entryId.
    const sweptThisPass = new Set<string>();
    for (const cert of certs) {
      if (cert.outcome !== 'pending') continue;
      if (sweptThisPass.has(cert.entryId)) continue;
      sweptThisPass.add(cert.entryId);

      if (surviveCertification(rootDir, cert.entryId)) {
        result.certsSurvived++;
        continue;
      }
      const age = ageInDays(typeof cert.ts === 'string' ? cert.ts : undefined, now);
      if (age !== null && age >= survivalWindow) result.certsUnproven++;
    }
  } catch (err) {
    log.component('#classroom-decay').warn('survived-flip pass failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Ruling 6: the same unproven count every pass is noise. Log at info
  // only when something happened this pass or the unproven count moved since
  // the previous pass over this root; otherwise debug.
  const prevUnproven = lastUnprovenByRoot.get(rootDir);
  lastUnprovenByRoot.set(rootDir, result.certsUnproven);
  const unprovenDelta = result.certsUnproven - (prevUnproven ?? 0);
  const level = survivalSweepLogLevel(result, prevUnproven);
  if (level === 'info') {
    log.flow('$classroom-fail-loop').info('survival sweep complete', {
      certsSurvived: result.certsSurvived,
      certsUnproven: result.certsUnproven,
      certsUnprovenDelta: unprovenDelta,
    });
  } else if (level === 'debug') {
    log.flow('$classroom-fail-loop').debug('survival sweep: unproven count unchanged', {
      certsUnproven: result.certsUnproven,
    });
  }

  return result;
}
