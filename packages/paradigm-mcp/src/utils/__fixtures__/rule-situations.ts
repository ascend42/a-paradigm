/**
 * Test support: record, as `paradigm situation confirm` does at a terminal,
 * a person's ruling for every situation of a fixture project that is written
 * `confirmed` or `real-case`. A fixture that means "this expectation is
 * believed" calls it; without it the map reads those sources as assumed
 * (#situation-rulings). The ruling file is in the test's temp home.
 */
import { aggregateFromDirectory } from '@a-company/premise-core';
import { isBelievedSource, readSituations } from '@a-company/purpose-core';
import { recordSituationRuling, situationPrint } from '../situation-rulings.js';

export async function ruleEverySituation(rootDir: string): Promise<number> {
  const aggregation = await aggregateFromDirectory(rootDir);
  let n = 0;
  for (const entry of aggregation.symbols) {
    if (entry.declared === false || (entry.type !== 'component' && entry.type !== 'flow')) continue;
    for (const s of readSituations(entry.data).situations) {
      if (!isBelievedSource(s.source)) continue;
      recordSituationRuling(rootDir, { ts: new Date().toISOString(), situation: `${entry.symbol}/${s.id}`, to: s.source as 'confirmed' | 'real-case', ...(s.ref ? { ref: s.ref } : {}), print: situationPrint(s) });
      n++;
    }
  }
  return n;
}
