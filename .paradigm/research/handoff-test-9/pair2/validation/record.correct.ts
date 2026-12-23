import { append, rowsOf, type EventLog } from '../log/store.ts';
import type { FlagRow, RunRow, Stored } from '../log/rows.ts';
import { countItems } from '../receipt/items.ts';
import type { Receipt } from '../receipt/parse.ts';
import { requireText } from '../util/check.ts';

export interface RunMeta {
  agent: string;
  tier: string;
}

export function recordRun(log: EventLog, receipt: Receipt, meta: RunMeta): Stored<RunRow & { flags: number }> {
  requireText(meta.agent, 'agent');
  requireText(meta.tier, 'tier');
  const counts = countItems(receipt);
  for (const flag of receipt.flags) {
    append(log, { type: 'flag', run: receipt.runId, code: flag.code, target: flag.target, text: flag.text });
  }
  const row = append(log, {
    type: 'run' as const,
    run: receipt.runId,
    agent: meta.agent,
    tier: meta.tier,
    receipt: 'parsed' as const,
    done: counts.done,
    na: counts.na,
    notdone: counts.notdone,
    flags: receipt.flags.length,
  });
  return row;
}

export function flagsOf(log: EventLog, runId: string): Stored<FlagRow>[] {
  return rowsOf(log, 'flag').filter((row) => row.run === runId);
}

export function recordBareRun(log: EventLog, runId: string, meta: RunMeta, receipt: 'unparsed' | 'missing'): Stored<RunRow> {
  requireText(runId, 'run id');
  requireText(meta.agent, 'agent');
  requireText(meta.tier, 'tier');
  const row = append(log, { type: 'run', run: runId, agent: meta.agent, tier: meta.tier, receipt, done: 0, na: 0, notdone: 0 });
  return row;
}
