/**
 * paradigm receipt waive <run> --reason "<why>" [--json]
 *
 * Records that a failed receipt claim stands as it is (#receipt-claims,
 * Paradigm 9.0 spec E5). Receipt ingest checks what a `done` line can be held
 * to; a claim that fails is kept in `.paradigm/.sessions/<session>.claims-failed`
 * and the Stop hook holds once for it. This verb is the recorded way past
 * that hold: it removes the run's failed claims from the session files and
 * appends one row to the overrides store (the repo's `.paradigm/events/
 * overrides.jsonl` by default, where every other override is recorded) with
 * `mechanism: "receipt-waive"`, the run, the agent type, the items and the
 * reason, plus a count-only row in the machine-home team funnel.
 *
 * It does not restore the delegation's credit and it does not edit the run's
 * row: the claim still failed, and reports count the waiver beside it.
 *
 * The reason is a person's sentence, at least 8 characters. It is stored and
 * never put into a prompt.
 *
 * Exit 1: not a Paradigm project, a run id of the wrong shape, a reason that
 * is too short, or no failed claim recorded for that run.
 *
 * Symbol: #receipt-command
 */

import * as fs from 'fs';
import * as path from 'path';
import { appendLearningRows } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { CLAIM_FAIL_TEXT, waiveFailedClaims, type ClaimFailCode } from '../../../../paradigm-mcp/src/utils/receipt-claims.js';
import { cleanReceiptText } from '../../../../paradigm-mcp/src/utils/receipt.js';
import { error, json as jsonOut, out, success } from '../../utils/cli-output.js';

export interface ReceiptWaiveOptions {
  reason?: string;
  json?: boolean;
  /** Project root (tests). Default: cwd. */
  root?: string;
}

export const WAIVE_REASON_MIN = 8;
const WAIVE_REASON_MAX = 300;

export async function receiptWaiveCommand(run: string, options: ReceiptWaiveOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const fail = (message: string): void => {
    if (options.json) jsonOut({ waived: false, error: message });
    else error(message);
    process.exitCode = 1;
  };
  if (!fs.existsSync(path.join(root, '.paradigm'))) return fail('This directory is not a Paradigm project (no .paradigm/ directory).');
  const id = String(run ?? '').trim().toLowerCase();
  if (!/^r-[0-9a-f]{8}$/.test(id)) return fail('A run id looks like r-1a2b3c4d. The Stop hook and `paradigm relay` name it.');
  const reason = cleanReceiptText(options.reason ?? '', WAIVE_REASON_MAX);
  if (reason.length < WAIVE_REASON_MIN) return fail(`Say why the claim stands: --reason "<at least ${WAIVE_REASON_MIN} characters>".`);

  const waived = waiveFailedClaims(root, id);
  if (!waived) return fail(`No failed claim is recorded for run ${id} in this project.`);

  const timestamp = new Date().toISOString();
  appendLearningRows('overrides', root, [{
    timestamp, type: 'receipt-waive', mechanism: 'receipt-waive', run: id, agent_type: waived.agentType, items: waived.items, reason,
  }]);
  try {
    appendLearningRows('team-funnel', root, [{ timestamp, type: 'receipt-waive', source: 'receipt-command', run: id, agent_type: waived.agentType, claims: waived.items.length }]);
  } catch {
    // the override row is the record; the funnel row is a count
  }
  if (options.json) {
    jsonOut({ waived: true, run: id, agent_type: waived.agentType, items: waived.items });
    return;
  }
  success(`Waived ${waived.items.length} failed claim${waived.items.length === 1 ? '' : 's'} of ${waived.agentType} run ${id}.`);
  for (const i of waived.items) {
    out(`  item ${i.item}: ${CLAIM_FAIL_TEXT[i.code as ClaimFailCode] ?? i.code} (${i.target})`);
  }
  out('Recorded in the overrides store. The delegation stays uncredited.');
}
