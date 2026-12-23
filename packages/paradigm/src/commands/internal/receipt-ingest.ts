/**
 * paradigm internal receipt-ingest [--event <e>] [--input <file>] [--root <dir>]
 *
 * The one writer behind an agent's return (#receipt-ingest). The Claude Code
 * hooks hand it their stdin object as it came:
 *
 *   SubagentStop                    last_assistant_message   (paradigm-subagent-stop.sh)
 *   PreToolUse on SubagentHandback  tool_input.message       (the same script; auto mode)
 *   PostToolUse on Agent            tool_response            (paradigm-delegation.sh, only
 *                                                             when the host delivered no stop)
 *
 * It parses the receipt at the end of the agent's text and writes the run row
 * (machine home), note-use and flags rows (user home, per repo), the per-run
 * state file the delegation hook reads, and the lines owed to the coordinator
 * (ingestReceipt in paradigm-mcp/src/utils/receipt.ts). The reply is never
 * read from a transcript file; the agent's transcript (`agent_transcript_path`)
 * is read only to count the run's tool calls, which decide whether a missing
 * receipt is asked for and whether the return is a delegation at all.
 *
 * stdout: nothing, or ONE line. For SubagentStop it is the hook JSON
 * `{"decision":"block","reason":…}`, printed when the reply had no receipt and
 * has not been asked yet; the hook prints it only when it has exactly that
 * shape. For post-agent it is `receipt-state <state> <credit|hold>`, which the
 * delegation hook reads. Either way the line is fixed words; nothing an agent
 * wrote is ever printed here.
 *
 * Exit 0 when the event was handled or is not one of ours; 1 when the input
 * could not be read as JSON or the project root is not a Paradigm project.
 * The hook then records `receipt: unread` itself.
 *
 * PARADIGM_RECEIPT_ASK=off: a missing receipt is recorded and never asked for.
 *
 * Symbol: #receipt-ingest
 */

import * as fs from 'fs';
import * as path from 'path';
import { hookPayloadToInput, ingestReceipt, type IngestResult } from '../../../../paradigm-mcp/src/utils/receipt.js';

export interface ReceiptIngestOptions {
  root?: string;
  /** A file holding the hook's stdin object. Default: stdin. */
  input?: string;
  /** subagent-stop | handback | post-agent. Default: read from the object. */
  event?: string;
}

/** A hook payload has no upper size (it carries the agent's whole reply); this is a refusal bound, not a cut. */
const INPUT_MAX_BYTES = 32 * 1024 * 1024;

function readInput(file: string | undefined): string {
  if (file) {
    if (fs.statSync(file).size > INPUT_MAX_BYTES) throw new Error('input too large');
    return fs.readFileSync(file, 'utf8');
  }
  return fs.readFileSync(0, 'utf8');
}

/** Ingest one hook payload. Returns null when it is not an agent return. Throws on unreadable input. */
export function runReceiptIngest(options: ReceiptIngestOptions, raw: string): IngestResult | null {
  const payload = JSON.parse(raw) as unknown;
  const root = path.resolve(options.root ?? process.cwd());
  if (!fs.existsSync(path.join(root, '.paradigm'))) throw new Error('not a Paradigm project');
  const input = hookPayloadToInput(payload, options.event);
  if (!input) return null;
  return ingestReceipt(root, input, { ask: process.env.PARADIGM_RECEIPT_ASK !== 'off' });
}

export async function receiptIngestCommand(options: ReceiptIngestOptions = {}): Promise<void> {
  try {
    const result = runReceiptIngest(options, readInput(options.input));
    if (!result) return;
    if (result.output) process.stdout.write(result.output + '\n');
    else if (options.event === 'post-agent') process.stdout.write(`receipt-state ${result.state} ${result.credited ? 'credit' : 'hold'}\n`);
  } catch {
    process.exitCode = 1;
  }
}
