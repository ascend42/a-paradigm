/**
 * #situation-rulings: the record that a PERSON ruled a situation's
 * expectation believed (Paradigm 9.0, review M3 / I6).
 *
 * A situation's `source` is a word in a `.purpose` file, and a `.purpose` file
 * is a file in the repository: an agent with Write permission, or a
 * repository that arrives by clone, can carry `source: confirmed` on anything.
 * A check tagged to a believed situation VERIFIES, so that word would let an
 * agent grant its own tests a standing only a person gives.
 *
 * So the word is a claim, and the ruling is a row in the USER home, per
 * repository, written by `paradigm situation confirm` at a terminal:
 *
 *   { ts, situation: "<symbol>/<id>", to: "confirmed"|"real-case", ref, print }
 *
 * `print` is a fingerprint of the situation's `when` and `expect` at the time
 * of the ruling. A situation whose case or expectation was changed afterwards
 * no longer matches its ruling: the person ruled on other words.
 *
 * Readers (the work map, and through its `checks.believed` list the
 * obligation and assessment readers) take `confirmed` or `real-case` with no
 * matching row as `assumed`, and count it as "claimed, not ruled".
 *
 * Read by PHYSICAL home, like #human-ruling: only the user-home file counts.
 * `.paradigm/events/situation-rulings.jsonl` in the repository stays a log a
 * person can read in a diff; it rules nothing.
 *
 * Limit, stated plainly: the user home is a folder on the same machine. An
 * agent with a shell could forge a row there. Permission to write in the
 * workspace is no longer enough, and a forged ruling is on the record.
 */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Situation } from '@a-company/purpose-core';
import { pathFor, type PathForOptions } from './learning-stores.js';

export interface SituationRulingRow {
  ts: string;
  /** `<symbol>/<situation id>` */
  situation: string;
  to: 'confirmed' | 'real-case';
  ref?: string;
  /** situationPrint of the situation as it was ruled on. */
  print: string;
}

/** The ruling file: user home, per repository, beside the promotion rulings. */
export function situationRulingsFile(rootDir: string, opts: PathForOptions = {}): string {
  return path.join(path.dirname(pathFor('promotion-decisions', 'user', path.resolve(rootDir), opts)), 'situation-rulings.jsonl');
}

/** 16 hex characters of the case and its expectations, in order. */
export function situationPrint(s: Pick<Situation, 'when' | 'expect'>): string {
  const body = JSON.stringify([String(s.when ?? ''), (Array.isArray(s.expect) ? s.expect : []).map((e) => [String(e?.medium ?? ''), String(e?.text ?? '')])]);
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

/** Append one ruling. The caller (`paradigm situation confirm`) has checked that a person is at a terminal. */
export function recordSituationRuling(rootDir: string, row: SituationRulingRow, opts: PathForOptions = {}): void {
  const file = situationRulingsFile(rootDir, opts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`, { encoding: 'utf8', mode: 0o600 });
}

/**
 * A predicate for the map builder: true when the LATEST ruling row for this
 * situation names its current source and its current words. Reads the file
 * once. Never throws: with no file, nothing is ruled.
 */
export function ruledSituations(rootDir: string, opts: PathForOptions = {}): (symbol: string, situation: Situation) => boolean {
  const latest = new Map<string, { to: string; print: string }>();
  try {
    const text = fs.readFileSync(situationRulingsFile(rootDir, opts), 'utf8');
    for (const line of text.split('\n').slice(-20000)) {
      if (!line.includes('"situation"')) continue;
      try {
        const row = JSON.parse(line) as Partial<SituationRulingRow>;
        if (typeof row.situation !== 'string' || typeof row.print !== 'string') continue;
        if (row.to !== 'confirmed' && row.to !== 'real-case') continue;
        latest.set(row.situation, { to: row.to, print: row.print });
      } catch { /* not a row */ }
    }
  } catch { /* no rulings recorded */ }
  return (symbol, situation) => {
    const row = latest.get(`${symbol}/${situation.id}`);
    return row !== undefined && row.to === situation.source && row.print === situationPrint(situation);
  };
}
