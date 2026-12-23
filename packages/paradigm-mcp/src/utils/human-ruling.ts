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
  /** The class term the ruling was given in, when the person named one. */
  term?: string;
  home: 'user';
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

function rulingFile(rootDir: string): string {
  return pathFor('promotion-decisions', 'user', rootDir);
}

/**
 * Record a promote ruling. Called by `paradigm classroom rule` after the
 * person confirmed at a terminal; nothing else may call it.
 */
export function recordHumanRuling(
  rootDir: string,
  input: { agent: string; journalId: string; allowRefined?: boolean; term?: string },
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

/** The refusal an agent sees when it asks for a promotion nobody ruled on. */
export function missingRulingMessage(agent: string, journalId: string): string {
  return (
    `No human ruling is recorded for ${agent} / ${journalId}, so nothing was promoted. ` +
    `A person records one at a terminal: paradigm classroom rule ${agent} ${journalId}. ` +
    'An agent cannot record it; ask the person, do not retry.'
  );
}
