/**
 * paradigm receipt waive <run> --reason "<why>" [--json]
 *
 * Records that a failed receipt claim stands as it is (#receipt-claims,
 * Paradigm 9.0 spec E5). Receipt ingest checks what a `done` line can be held
 * to; a claim that fails is kept in the session's machine-home folder
 * (`claims-failed`, #session-state) and the Stop hook holds once for it. This verb is the recorded way past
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
 * WHERE IT IS RUN (review M5): a waiver is a person's ruling. Run at a
 * terminal it is recorded as `via: terminal` and the claim is cleared. Run
 * anywhere else (a pipe, an agent's shell tool) it is still recorded, as
 * `via: non-terminal`, the Stop hook stops holding, and from then on it says
 * at every stop, as an advisory, that the run's claims were waived away from
 * a terminal. A terminal check is NOT a security boundary: an agent with a
 * shell can allocate a pseudo-terminal. It makes the common case honest and
 * the record say which it was; it does not stop a determined process.
 *
 * Exit 1: not a Paradigm project, a run id of the wrong shape, a reason that
 * is too short, or no failed claim recorded for that run.
 *
 * Symbol: #receipt-command
 */

import * as fs from 'fs';
import * as path from 'path';
import { appendLearningRows } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { CLAIM_FAIL_TEXT, failedClaimSessionRoots, waiveFailedClaims, type ClaimFailCode } from '../../../../paradigm-mcp/src/utils/receipt-claims.js';
import { cleanReceiptText } from '../../../../paradigm-mcp/src/utils/receipt.js';
import { error, json as jsonOut, out, success } from '../../utils/cli-output.js';

export interface ReceiptWaiveOptions {
  reason?: string;
  json?: boolean;
  /** Project root (tests). Default: cwd. */
  root?: string;
  /** Whether a person is at a terminal (tests). Default: stdin and stdout are both a TTY. */
  terminal?: boolean;
}

/** True when both stdin and stdout are a terminal. Not a security boundary (see the header). */
export function atTerminal(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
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

  const terminal = options.terminal ?? atTerminal();
  const via = terminal ? 'terminal' : 'non-terminal';
  const sessions: string[] = [];
  const waived = waiveFailedClaims(root, id, { terminal, onSession: (s) => sessions.push(s) });
  if (!waived) {
    let looked: string[] = [];
    try { looked = failedClaimSessionRoots(root); } catch { /* no home directory: nothing was looked in */ }
    const where = looked.length > 0 ? `\n  Looked in the session folders of this project's machine home:\n  ${looked.join('\n  ')}` : '\n  No machine home could be found for this project.';
    return fail(`No failed claim is recorded for run ${id} in this project.${where}`);
  }

  const timestamp = new Date().toISOString();
  appendLearningRows('overrides', root, [{
    timestamp, type: 'receipt-waive', mechanism: 'receipt-waive', run: id, agent_type: waived.agentType, items: waived.items, reason, via,
  }]);
  try {
    appendLearningRows('team-funnel', root, [{ timestamp, type: 'receipt-waive', source: 'receipt-command', run: id, agent_type: waived.agentType, claims: waived.items.length, via }]);
  } catch {
    // the override row is the record; the funnel row is a count
  }
  if (options.json) {
    jsonOut({ waived: true, run: id, agent_type: waived.agentType, items: waived.items, via, sessions });
    return;
  }
  success(`Waived ${waived.items.length} failed claim${waived.items.length === 1 ? '' : 's'} of ${waived.agentType} run ${id}, in session ${sessions.join(', ')}.`);
  for (const i of waived.items) {
    out(`  item ${i.item}: ${CLAIM_FAIL_TEXT[i.code as ClaimFailCode] ?? i.code} (${i.target})`);
  }
  out('Recorded in the overrides store. The delegation stays uncredited.');
  if (!terminal) out('Not run at a terminal: recorded as such, and the Stop hook will keep saying so.');
}
