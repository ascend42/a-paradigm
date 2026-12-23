/**
 * The receipt form, as text (#receipt-form).
 *
 * The one place the printed form lives: the generated agent definitions
 * (#agent-definition, plugins/paradigm/agents/*.md), the body
 * `paradigm_orchestrate_inline` hands an agent, the one question asked when a
 * reply had no receipt (#receipt, RECEIPT_ASK_TEXT) and the form the start
 * brief pre-prints all take their lines from here, so a small model sees the
 * same line wherever a form reaches it.
 *
 * It imports #brief-role-items only (which imports nothing and defines the
 * item line), on purpose: `packages/paradigm/scripts/generate-agents.mjs`
 * loads this file through esbuild with nothing else of the package. #receipt
 * and #brief-start may import this file; neither it nor #brief-role-items
 * may import them.
 */

import { ITEM_EVIDENCE_SLOT, ITEM_STATUS_CHOICES, itemFormLine } from './brief-role-items.js';

/** The closed list of codes a `blocker` or `flag` line may carry. */
export const RECEIPT_FORM_CODES = [
  'tool-missing',
  'material-missing',
  'cannot-observe',
  'ledger-missing',
  'ledger-wrong',
  'note-wrong',
  'wrong-agent',
  'slow',
  'check-unmeetable',
  'needs-tier',
  'other',
] as const;
export type ReceiptFormCode = (typeof RECEIPT_FORM_CODES)[number];

/** What each code means, in a few words: without them agents invented codes, and one complaint was stored under four keys. */
export const RECEIPT_FORM_CODE_MEANINGS: Record<ReceiptFormCode, string> = {
  'tool-missing': 'a tool your instructions name is not available to you',
  'material-missing': 'something the task should have handed you is not there (a diff, a spec, a file)',
  'cannot-observe': 'you have no way to run or see what you were asked to judge',
  'ledger-missing': 'a .purpose file says nothing about something you needed to know',
  'ledger-wrong': 'a .purpose file or the index says something the code contradicts',
  'note-wrong': 'a note you were given is wrong or does not apply',
  'wrong-agent': 'this task belongs to another role',
  slow: 'a tool or a check took too long to be useful',
  'check-unmeetable': 'a check you were given cannot be run or cannot pass as written',
  'needs-tier': 'this needs a larger model',
  other: 'none of these; say what in the reason',
};

/** The code list as a form prints it: one line a code, the code padded to one column. */
export const RECEIPT_FORM_CODE_LINES: string[] = RECEIPT_FORM_CODES.map((c) => ` ${c.padEnd(17)} ${RECEIPT_FORM_CODE_MEANINGS[c]}`);

/**
 * One item line of a printed form: `item c1 <done | na | notdone> <evidence or reason>`.
 * The line prints its status choices: with the bare `item c1`, a lower-tier
 * model left the status word off 8 of 39 times (handoff run 3). The line is
 * defined once, in #brief-role-items (`itemFormLine`), and taken from there.
 */
export const receiptItemLine: (id: string) => string = itemFormLine;

/** What follows an item's id on a printed form line. */
export const RECEIPT_ITEM_BLANK = `${ITEM_STATUS_CHOICES} ${ITEM_EVIDENCE_SLOT}`;

/** The item line of a form that has no item list of its own. */
export const RECEIPT_ITEM_LINE = receiptItemLine('c1');

/**
 * The two optional lines of every form. They are printed INSIDE the block,
 * above END, to be deleted or filled in: printed under END they drew the
 * agent's own lines there, outside the block.
 */
export const RECEIPT_FORM_OPTIONAL_LINES = ['blocker <code> <target> <why>', 'flag <code> <target> <what>'];

/** What a form says about a target. */
export const RECEIPT_FORM_TARGET_RULE = '<target> is ONE token: a file path, a tool name or a #symbol.';

/** The first line of a form with no run id. A brief that carries a run id prints `RECEIPT <run>` instead. */
export const RECEIPT_FORM_OPEN = 'RECEIPT --';
export const RECEIPT_FORM_CLOSE = 'END';

/**
 * A whole form, as lines: the opening line (with the run id when there is
 * one), one item line per id, the two optional lines, END. With no ids it is
 * the generic form: one `item c1` line the agent repeats for each thing asked.
 */
export function receiptFormLines(ids: readonly string[] = [], run?: string): string[] {
  return [
    run ? `RECEIPT ${run}` : RECEIPT_FORM_OPEN,
    ...(ids.length > 0 ? ids.map(receiptItemLine) : [RECEIPT_ITEM_LINE]),
    ...RECEIPT_FORM_OPTIONAL_LINES,
    RECEIPT_FORM_CLOSE,
  ];
}
