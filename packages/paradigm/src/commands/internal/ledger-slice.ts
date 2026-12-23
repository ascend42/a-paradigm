/**
 * paradigm internal brief --file <rel> [--agent-type <t>] [--format hook-json|text] [--channel edit|bash|read]
 * paradigm internal ledger-slice --file <rel> --format hook-json [--max-chars 1200]   (the 8.5 name, kept: installed hooks call it)
 *
 * One implementation behind both names; the renderer itself is #brief
 * (paradigm-mcp utils/brief.ts). `--format text` prints the text alone, for a
 * person (`paradigm brief <files>` is the public spelling).
 *
 * What the first-source-edit hook (claude-code-team-gate.sh) puts in the
 * model's context: the ledger slice of the file about to be edited, as one
 * complete PreToolUse hook JSON object on stdout. The shell prints that line
 * as it is, so it never quotes or parses repository text.
 *
 *   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
 *
 * With `--channel bash` the file was already written by a Bash command (the
 * hook's PostToolUse channel): the object says PostToolUse, the heading says
 * the change was made through the shell, and a line asks for the change to be
 * checked against what follows. `--others <n>` counts the other source files
 * the same command changed.
 *
 * With --meta a second line follows, built from fixed words and integers only
 * (`ledger-slice-meta slice=… edges=… owner=… traps=N checks=N dropped=N
 * chars=N [deptraps=N] [reason=…]`); the hook copies those into its
 * team-funnel row.
 *
 * The text is repository data placed in a prompt, so it is framed and
 * filtered (Aegis, slice 6 review): a line says it is reference data, names
 * must be plain, a check is shown only when it reads as a plain test command,
 * invisible characters are stripped, and a trap or check the sanitiser alters
 * is left out and counted (`dropped`).
 *
 * Read-only (#command-policy), and cheap: it reads the persisted import scan
 * and never builds one. When `.paradigm/import-edges.json` is absent the text
 * says importers were not derived (`import-edges-not-built`); `paradigm
 * reindex` (the SessionStart hook runs it) builds the scan. Fail closed: on
 * any error, or a file outside the project, nothing is printed and the exit
 * code is 1, and the hook falls back to its fixed reminder text.
 *
 * Symbol: #ledger-slice-command
 */

import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import type { LedgerSliceContext } from '../../../../paradigm-mcp/src/utils/ledger-slice.js';
import { buildBrief, briefMetaLine, type LedgerPushMeta } from '../../../../paradigm-mcp/src/utils/brief.js';

// The renderer lives in #brief (paradigm-mcp utils/brief.ts) since 9.0, where
// the compiled brief index also calls it. These names stay exported from here.
export {
  AFTER_THE_FACT,
  DATA_FRAMING,
  LEDGER_PUSH_DEFAULT_CHARS,
  TEAM_REMINDER,
  cleanItem,
  cleanLine,
  isPlainTestCommand,
  renderLedgerPush,
  safeName,
  type LedgerPushMeta,
  type PushChannel,
  type RenderOptions,
  type SliceOwner,
} from '../../../../paradigm-mcp/src/utils/brief.js';

export interface LedgerSliceCommandOptions {
  file?: string;
  root?: string;
  format?: string;
  maxChars?: string | number;
  teamReminder?: boolean;
  first?: boolean;
  meta?: boolean;
  /** `bash`: the PostToolUse channel (the file is already changed). `read`: the Read hook's wording. */
  channel?: string;
  /** The agent type the brief is for (a slot for phase 4's notes; nothing reads it yet). */
  agentType?: string;
  /** Bash channel: other source files the same command changed. */
  others?: string | number;
  /** Add the owning component's description line. */
  description?: boolean;
  /** Set by `internal brief`: `--format text` is accepted. */
  allowText?: boolean;
}

/** The two output lines (hook JSON, then the meta line). Throws when no slice can be built. */
export async function ledgerSliceHookOutput(options: LedgerSliceCommandOptions): Promise<{ json: string; metaLine: string; meta: LedgerPushMeta; text: string }> {
  const format = options.format ?? 'hook-json';
  // The 8.5 name answers hook JSON only, as it always did; `internal brief` also prints text.
  if (format !== 'hook-json' && !(format === 'text' && options.allowText === true)) throw new Error(`unknown format: ${options.format}`);
  if (!options.file) throw new Error('--file is required');
  const channel = options.channel ?? 'edit';
  if (channel !== 'edit' && channel !== 'bash' && channel !== 'read') throw new Error(`unknown channel: ${options.channel}`);
  const root = path.resolve(options.root ?? process.cwd());

  const aggregation = await aggregateFromDirectory(root);
  const ctx: LedgerSliceContext = { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
  // This verb runs inside a 5 s hook: it reads the persisted import scan and
  // never builds one (no whole-repository scan, nothing written).
  const brief = buildBrief(ctx, {
    file: options.file,
    channel,
    agentType: options.agentType,
    maxChars: Number(options.maxChars),
    teamReminder: options.teamReminder === true,
    first: options.first === true,
    others: Number(options.others) || 0,
    includeDescription: options.description === true,
  });
  if (!brief) throw new Error('no slice: not-found');
  return {
    json: JSON.stringify({ hookSpecificOutput: { hookEventName: channel === 'bash' ? 'PostToolUse' : 'PreToolUse', additionalContext: brief.text } }),
    metaLine: briefMetaLine(brief.meta),
    meta: brief.meta,
    text: brief.text,
  };
}

export async function ledgerSliceCommand(options: LedgerSliceCommandOptions = {}): Promise<void> {
  try {
    const { json, metaLine, text } = await ledgerSliceHookOutput(options);
    const body = options.format === 'text' ? text : json;
    process.stdout.write(`${body}\n${options.meta ? `${metaLine}\n` : ''}`);
  } catch {
    process.exitCode = 1;
  }
}
