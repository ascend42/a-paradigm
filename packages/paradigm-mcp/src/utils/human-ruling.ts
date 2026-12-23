/**
 * #human-ruling: the recorded human ruling a gated promotion needs
 * (9.0 slice 1.7; T-2026-12-21-004 item 2).
 *
 * `paradigm_classroom` op `promote` used to promote any journal id it was
 * handed: the only guard was the host's tool permission prompt. Now the
 * promotion function itself looks for a ruling row a person recorded for that
 * agent and journal id, and refuses without one.
 *
 * A ruling is one row in the promotion-decisions store, in the USER home:
 *   { kind: 'human-ruling', ts, agent, journalId, ruling: 'promote',
 *     ruledBy, via: 'terminal', allowRefined?, term? }
 * The only writer is `paradigm classroom rule`, which runs only at a terminal
 * and asks for a typed confirmation. No MCP tool writes one.
 *
 * Read by PHYSICAL home: only the user-home file counts. A row in the
 * repository's own promotion-decisions.jsonl (a file any Write/Edit or a
 * cloned repository can carry) is never a ruling, whatever `home` it claims.
 *
 * Limit, stated plainly: this is a file on the same machine. An agent with a
 * shell could forge the row. The check moves promotion from "one tool call"
 * to "forge a record in the user home", and a forged ruling is on the record.
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { currentAuthor, pathFor } from './learning-stores.js';

export interface HumanRulingRow {
  kind: 'human-ruling';
  ts: string;
  agent: string;
  journalId: string;
  ruling: 'promote';
  /** Hashed author id (learning-stores currentAuthor); never a raw email or username. */
  ruledBy: string;
  via: 'terminal';
  /** The person agreed that a refined form of the snippet may be stored instead of the journal's own text. */
  allowRefined?: boolean;
  /**
   * sha256 of the refined text the person was SHOWN and ruled on (refinedFormSha).
   * A refined form is promoted only when it is that text (9.0, Loid I8): a ruling
   * with `allowRefined` and no hash was given without seeing any text, and allows none.
   */
  refinedSha?: string;
  /** The class term the ruling was given in, when the person named one. */
  term?: string;
  home: 'user';
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

/** The fingerprint of a refined form: sha256 of the text with runs of whitespace as one space, trimmed. */
export function refinedFormSha(text: string): string {
  return createHash('sha256').update(String(text).replace(/\s+/g, ' ').trim()).digest('hex');
}

function rulingFile(rootDir: string): string {
  return pathFor('promotion-decisions', 'user', rootDir);
}

/**
 * Record a promote ruling. Called by `paradigm classroom rule` after the
 * person confirmed at a terminal; nothing else may call it.
 */
export function recordHumanRuling(
  rootDir: string,
  input: { agent: string; journalId: string; allowRefined?: boolean; /** The refined text the person was shown. */ refinedForm?: string; term?: string },
): HumanRulingRow {
  if (!ID_RE.test(input.agent) || !ID_RE.test(input.journalId)) {
    throw new Error('human ruling: agent and journal id must be plain ids');
  }
  const term = typeof input.term === 'string' && input.term.trim() ? input.term.trim().slice(0, 80) : undefined;
  const row: HumanRulingRow = {
    kind: 'human-ruling',
    ts: new Date().toISOString(),
    agent: input.agent,
    journalId: input.journalId,
    ruling: 'promote',
    ruledBy: currentAuthor(rootDir),
    via: 'terminal',
    ...(input.allowRefined ? { allowRefined: true } : {}),
    ...(input.allowRefined && typeof input.refinedForm === 'string' && input.refinedForm.trim() ? { refinedSha: refinedFormSha(input.refinedForm) } : {}),
    ...(term ? { term } : {}),
    home: 'user',
  };
  const file = rulingFile(rootDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return row;
}

/** The latest promote ruling recorded for this agent and journal id, or null. Never throws. */
export function findHumanRuling(rootDir: string, agent: string, journalId: string): HumanRulingRow | null {
  let text: string;
  try {
    text = fs.readFileSync(rulingFile(rootDir), 'utf8');
  } catch {
    return null;
  }
  let found: HumanRulingRow | null = null;
  for (const line of text.split('\n')) {
    if (!line.includes('"human-ruling"')) continue;
    try {
      const row = JSON.parse(line) as Partial<HumanRulingRow>;
      if (
        row.kind === 'human-ruling' && row.ruling === 'promote' && row.via === 'terminal' &&
        row.agent === agent && row.journalId === journalId && typeof row.ts === 'string'
      ) {
        found = row as HumanRulingRow;
      }
    } catch {
      // not a row
    }
  }
  return found;
}

// --- A person's confirmation of one scenario run (9.0, Loid I5) --------------
//
// `paradigm_classroom` op `scenario_run` took `human_confirmed: true` from its
// caller, a model, and a confirmed run is what marks a certification survived
// or overturns it. The confirmation is now a row a person records at a
// terminal with `paradigm classroom confirm-run`, in the same user-home store
// and with the same limit as a promote ruling (see the top of this file):
//   { kind: 'run-ruling', ts, scenarioId, entryId, result, ruledBy,
//     via: 'terminal', term?, home: 'user' }
// A run the caller calls confirmed with no such row is recorded unconfirmed
// and flips nothing (#probe-runs).

export interface RunRulingRow {
  kind: 'run-ruling';
  ts: string;
  scenarioId: string;
  /** The notebook entry (or skill) the run probes. */
  entryId: string;
  /** What the person saw: the learning held, or it broke. */
  result: 'held' | 'broke';
  ruledBy: string;
  via: 'terminal';
  term?: string;
  home: 'user';
}

/** Record that a person confirmed one scenario run's result. Called by `paradigm classroom confirm-run` after the person answered at a terminal; nothing else may call it. */
export function recordRunRuling(
  rootDir: string,
  input: { scenarioId: string; entryId: string; result: 'held' | 'broke'; term?: string },
): RunRulingRow {
  // an entry id may be a skill certification's (`skill:retry@1.0.0`)
  if (!ID_RE.test(input.scenarioId) || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/.test(input.entryId) || input.scenarioId.includes('..')) {
    throw new Error('run ruling: scenario and entry id must be plain ids');
  }
  if (input.result !== 'held' && input.result !== 'broke') throw new Error('run ruling: result must be held or broke');
  const term = typeof input.term === 'string' && input.term.trim() ? input.term.trim().slice(0, 80) : undefined;
  const row: RunRulingRow = {
    kind: 'run-ruling',
    ts: new Date().toISOString(),
    scenarioId: input.scenarioId,
    entryId: input.entryId,
    result: input.result,
    ruledBy: currentAuthor(rootDir),
    via: 'terminal',
    ...(term ? { term } : {}),
    home: 'user',
  };
  const file = rulingFile(rootDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return row;
}

/**
 * The latest confirmation a person recorded for this scenario, entry and
 * result, or null. `since` (an ISO time: the certification under test) leaves
 * out a confirmation given before it, so a ruling on an earlier certification
 * of the same entry confirms nothing now. A row that names a term confirms a
 * run of that term only. Only the user-home file is read. Never throws.
 */
export function findRunRuling(
  rootDir: string,
  q: { scenarioId: string; entryId: string; result: 'held' | 'broke'; term?: string; since?: string },
): RunRulingRow | null {
  let text: string;
  try {
    text = fs.readFileSync(rulingFile(rootDir), 'utf8');
  } catch {
    return null;
  }
  const since = q.since ? Date.parse(q.since) : NaN;
  const term = typeof q.term === 'string' ? q.term.trim() : '';
  let found: RunRulingRow | null = null;
  for (const line of text.split('\n')) {
    if (!line.includes('"run-ruling"')) continue;
    try {
      const row = JSON.parse(line) as Partial<RunRulingRow>;
      if (
        row.kind !== 'run-ruling' || row.via !== 'terminal' || typeof row.ts !== 'string' ||
        row.scenarioId !== q.scenarioId || row.entryId !== q.entryId || row.result !== q.result
      ) continue;
      if (typeof row.term === 'string' && row.term && row.term !== term) continue;
      if (!Number.isNaN(since) && !(Date.parse(row.ts) >= since)) continue;
      found = row as RunRulingRow;
    } catch {
      // not a row
    }
  }
  return found;
}

/** What a caller is told when it calls a run confirmed and no person confirmed it. */
export function missingRunRulingMessage(scenarioId: string, entryId: string, result: 'held' | 'broke', term?: string): string {
  return (
    'No person confirmed this run at a terminal, so it was recorded as unconfirmed and changed no certification. ' +
    `A person who saw the result records it: paradigm classroom confirm-run ${scenarioId} ${entryId} --result ${result}${term ? ` --term ${term}` : ''}. ` +
    'Then record the run again. An agent cannot record the confirmation; ask the person, do not retry.'
  );
}

/** The refusal an agent sees when it asks for a promotion nobody ruled on. */
export function missingRulingMessage(agent: string, journalId: string): string {
  return (
    `No human ruling is recorded for ${agent} / ${journalId}, so nothing was promoted. ` +
    `A person records one at a terminal: paradigm classroom rule ${agent} ${journalId}. ` +
    'An agent cannot record it; ask the person, do not retry.'
  );
}
