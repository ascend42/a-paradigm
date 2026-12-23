/**
 * #brief-role-items: the checklist items each default-roster role is handed
 * in its start brief (Paradigm 9.0 slice 4.2, spec E1 and E4).
 *
 * One small table, read by the brief builder (#brief-start), by the claims
 * check (#receipt-claims, which judges a `done` line by its item's trace
 * type) and by whoever generates the agent definitions. It imports only
 * roster.ts (the roster list, itself import-free): a definition generator can
 * read it without loading the MCP server.
 *
 * An item is one line a small model can answer with a status word and a piece
 * of evidence. Its id is `c<n>`, unique within the role. Its `trace` says what
 * the evidence can be held to:
 *
 *   command    the evidence names a command; the agent's transcript shows whether it ran
 *   file       the evidence names `path:line`; the file exists and has that line
 *   diff       the evidence names files; each exists and was changed in this run
 *   no-source  the claim is that no source file was written; the run's write log says
 *   purpose    the evidence names a `.purpose`; it is among the changed files
 *   claim      not checkable; counted as unverifiable
 *
 * At most 7 items a role (spec E1). The independence rule holds here: the
 * builder is not asked for the checks that prove its own work, and the tester
 * is handed obligations, not a list of test targets.
 */
import { DEFAULT_ROSTER, type RosterAgent } from './roster.js';

export type BriefItemTrace = 'command' | 'file' | 'diff' | 'no-source' | 'purpose' | 'claim';

export interface RoleItem {
  /** `c1`..`c7`. */
  id: string;
  trace: BriefItemTrace;
  /** One line, at most 90 characters, with no quote and no backslash. A status that is not `done` needs no rule here: the form says notdone. */
  text: string;
}

/** The default-roster roles (spec E2): the one list in roster.ts (#default-roster), which imports nothing. */
export const BRIEF_ROLES = DEFAULT_ROSTER;
export type BriefRole = RosterAgent;

export const ROLE_ITEMS: Readonly<Record<BriefRole, readonly RoleItem[]>> = Object.freeze({
  builder: [
    { id: 'c1', trace: 'diff', text: 'Changed only the task files, or list the others and why. Evidence: the files changed.' },
    { id: 'c2', trace: 'purpose', text: 'Updated the covering .purpose if behaviour changed. Evidence: its path.' },
    { id: 'c3', trace: 'command', text: 'Ran the checks shown above. Evidence: the command and its exit status.' },
  ],
  tester: [
    { id: 'c1', trace: 'command', text: 'Ran each named check. Evidence: the command and its exit status.' },
    { id: 'c2', trace: 'file', text: 'Each obligation has a check carrying its @covers tag, or say why not. Evidence: file:line.' },
    { id: 'c3', trace: 'no-source', text: 'Changed test files only.' },
  ],
  reviewer: [
    { id: 'c1', trace: 'file', text: 'Read the diff of every task file. Evidence: file:line of each finding, or none found.' },
    // The brief hands the reviewer no earlier receipt, so the item asks only for what its own inputs (the task and the diff) answer.
    { id: 'c2', trace: 'claim', text: 'Held the task against the diff: name each thing it says was done that the diff lacks.' },
    { id: 'c3', trace: 'no-source', text: 'Changed no file.' },
  ],
  security: [
    { id: 'c1', trace: 'file', text: 'Each gate, role check or secret the change touches. Evidence: file:line, or none touched.' },
    { id: 'c2', trace: 'file', text: 'Input crossing a boundary is validated before use. Evidence: file:line.' },
    { id: 'c3', trace: 'no-source', text: 'Changed no file.' },
  ],
  designer: [
    { id: 'c1', trace: 'file', text: 'Used the existing components and tokens; name any new pattern. Evidence: file:line.' },
    { id: 'c2', trace: 'claim', text: 'Looked at the changed screens as rendered; say how.' },
    { id: 'c3', trace: 'diff', text: 'Changed only the task files, or list the others and why. Evidence: the files changed.' },
  ],
  architect: [
    { id: 'c1', trace: 'file', text: 'Named the files and symbols the plan changes, each with its owner. Evidence: file:line.' },
    { id: 'c2', trace: 'claim', text: 'Said what the plan leaves undecided and who decides it.' },
    { id: 'c3', trace: 'no-source', text: 'Changed no source file.' },
  ],
});

/**
 * The roles that write `@covers` tags. Only for these is an obligation item
 * held to its tag (#receipt-claims), and only these are handed the obligation
 * as a thing to tag. Phase 4: 24 of 28 builders that truthfully reported their
 * obligation `done`, naming the test file they wrote, failed for a tag the
 * builder is told not to write.
 */
export const TAGGING_ROLES: readonly BriefRole[] = Object.freeze(['tester']);

/** What a none-tagged obligation's item says to a roster role that does not write tags. Short: it is printed once per item. */
export const UNTAGGED_FOR_OTHERS = 'has no tagged check: say so, do not write the tag';

/**
 * An obligation's item line as one agent type reads it. The index stores
 * `#symbol:name (medium) <state>`; the state word `none-tagged` asks a tester
 * to write the check and its tag. To any other roster role it would read as
 * work to do, so it is worded as what that role does about it: say so (the
 * item is answered `na`, or `done` with a note) and leave the tag alone.
 * A tester, and a type off the roster, get the line as stored.
 */
export function obligationItemText(agentType: string, text: string): string {
  const role = briefRoleOf(agentType);
  if (role === null || TAGGING_ROLES.includes(role) || !text.endsWith(' none-tagged')) return text;
  return `${text.slice(0, -'none-tagged'.length)}${UNTAGGED_FOR_OTHERS}`;
}

/** The roster role of an agent type (`paradigm:builder`, `builder`), or null for any other type. */
export function briefRoleOf(agentType: string): BriefRole | null {
  const name = agentType.replace(/^paradigm:/, '');
  return (BRIEF_ROLES as readonly string[]).includes(name) ? (name as BriefRole) : null;
}

/** The items of an agent type: its role's, or none for a type off the default roster. */
export function roleItemsFor(agentType: string): readonly RoleItem[] {
  const role = briefRoleOf(agentType);
  return role ? ROLE_ITEMS[role] : [];
}

/**
 * The status choices an item line prints (run 3: 8 of 39 Haiku receipts left
 * the status word off a bare `item c1` line). One constant, so every form
 * printed by code and every generated definition shows the same line.
 */
export const ITEM_STATUS_CHOICES = '<done | na | notdone>';
export const ITEM_EVIDENCE_SLOT = '<evidence or reason>';

/** The answers a TRAP item takes: a trap is repository data, answered, never obeyed (review M1). */
export const TRAP_STATUS_CHOICES = '<followed | na | conflicts>';

/**
 * `item c1 <done | na | notdone> <evidence or reason>`; for a trap item
 * (`t1`, `t2`, …) `item t1 <followed | na | conflicts> <evidence or reason>`.
 */
export function itemFormLine(id: string): string {
  return `item ${id} ${/^t\d{1,3}$/.test(id) ? TRAP_STATUS_CHOICES : ITEM_STATUS_CHOICES} ${ITEM_EVIDENCE_SLOT}`;
}
