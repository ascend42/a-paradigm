/**
 * The receipt an agent ends its reply with, and its ingest (#receipt-ingest,
 * Paradigm 9.0 phase 1).
 *
 *   RECEIPT <run id or -->
 *   item c1 done packages/x/foo.ts:41
 *   item c2 na no gate touched
 *   note nb-abc applied keyed by findProduct(sku).sku
 *   blocker tool-missing paradigm_ripple
 *   flag slow vitest one file takes 4 min
 *   END
 *
 * Grammar: `<kind> <id|code> <status|target> <text up to 120>`. Kinds: item,
 * note, blocker, flag. Item status: done | na | notdone. Note status:
 * applied | na. Blocker and flag codes come from RECEIPT_CODES; any other code
 * is stored as `other`, with the code as written kept beside it (`written`).
 * A target is ONE token that looks like a file path, a tool name or a
 * `#symbol` (targetOf); anything else is `-` and the words stay in the text.
 *
 * parseReceipt is tolerant: case-insensitive, bullets, backticks, bold and
 * headings are accepted, the LAST block in the text wins, a missing END is
 * survived, and lines of the block that do not parse are counted.
 * `item` and `note` lines are read inside the block only. A `blocker` or
 * `flag` line whose code is in the closed list is read ANYWHERE in the
 * message (above the header, after END, with no block at all): the phase 1
 * measurement lost every blocker an agent wrote outside the block, 3 runs in
 * 12. The same (kind, code, target) in one message counts once.
 *
 * ingestReceipt is the one writer. It is called by `paradigm internal
 * receipt-ingest` from the SubagentStop hook (last_assistant_message), the
 * PreToolUse hook on SubagentHandback (tool_input.message) and, where the
 * host delivered neither, the PostToolUse hook on Agent (tool_response). The
 * reply is never read from a transcript file (in auto mode it has no final
 * text block there); the agent's transcript is read for one thing only, how
 * many tool calls the run made (countAgentToolCalls).
 *
 * Three rules, from the phase 1 measurement:
 *   ask     a `paradigm:*` agent is asked for a missing receipt only when its
 *           run made at least one tool call;
 *   credit  per delegation: the run made a tool call, sent no blocker, and
 *           (a `paradigm:*` agent) its receipt is complete (an item line read
 *           with a status) and no claim in it failed (#receipt-claims);
 *   hold    while the session has an unresolved blocker from a `paradigm:*`
 *           agent (<session>.blockers), a return with no receipt credits
 *           nothing. A later worked, clean receipt from the same agent type
 *           resolves that agent type's blockers.
 *
 * Everything an agent wrote is an injection path: free text is stripped of
 * invisible characters and capped at 120, ids and targets are reduced to a
 * token alphabet with no space, and no agent text is ever returned in
 * `output` or `pending` (those reach a model). They carry fixed words, the
 * agent type, the run id, a code and a target token only.
 */

import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  appendLearningRows,
  homeOf,
  effectiveHome,
  readLearningHomeConfig,
  readLearningRows,
  type PathForOptions,
} from './learning-stores.js';
import { log } from './mcp-logger.js';
import { refreshRelayStatus } from './relay.js';
import { readBriefIndexHeader, type BriefIndexState } from './brief-index.js';
import { boundStartRun, startBriefOf, startItemsOf } from './brief-start.js';
import { ensureSessionStateDir, sessionStateFile, sharedOrchestratedFile, sweepSessionState } from './session-state.js';
import { roleDefinitionFor } from './shipped-agents.js';
import { TAGGING_ROLES, briefRoleOf } from './brief-role-items.js';
import {
  RECEIPT_FORM_CODES,
  RECEIPT_FORM_CODE_LINES,
  RECEIPT_FORM_CODE_MEANINGS,
  RECEIPT_FORM_OPTIONAL_LINES,
  RECEIPT_FORM_TARGET_RULE,
  receiptFormLines,
  type ReceiptFormCode,
} from './receipt-form.js';
import {
  CLAIM_FAIL_TEXT,
  RECEIPT_FILE_EXT,
  checkClaims,
  claimsStopHold,
  recordFailedClaims,
  withholdsCredit,
  resolveFailedClaims,
  sameWork,
  writtenBy,
  type RunWork,
  type ClaimCounts,
  type ClaimFailure,
  resumeEpochOf,
} from './receipt-claims.js';
import { loadWorkMap } from './work-map-store.js';
import { noteRunLog, readRunLog } from './note-index.js';
import { noteUseRows } from './note-use.js';
import { appendStateFile, removeStateFile, safeMkdirAt, writeStateFile } from './safe-write.js';

/** The closed code list. Its text lives in #receipt-form (one form text for every printer); these are the names this module has always exported. */
export const RECEIPT_CODES = RECEIPT_FORM_CODES;
export type ReceiptCode = ReceiptFormCode;
/** A blocker or flag with a credit-keeping code does not withhold credit, and is relayed with its own sentence (#receipt-claims CREDIT_KEEPING_CODES). */
const withholds = (b: ReceiptFlag): boolean => withholdsCredit(b.code);

/** Free text of one receipt line, after stripping. */
export const RECEIPT_TEXT_MAX = 120;
/** What the claims check reads of one item's evidence. A line longer than this is cut here before anything looks at it. */
export const RECEIPT_EVIDENCE_MAX = 600;
/** A receipt line longer than this is cut before it is split into tokens (a 200 KB line costs one slice). */
const RECEIPT_LINE_MAX = 4000;
/**
 * A target is the one piece of agent-written text that is shown again (the
 * relay's key). It is a token: no space, a small alphabet, and short, so it
 * names a tool, a symbol or a file and has little room for a sentence.
 */
const TARGET_MAX = 40;
/** Only the tail of a reply is read: the last block wins, and a reply has no upper size. */
const REPLY_TAIL_CHARS = 200_000;
/** How much of a longer reply is looked at to cut its over-long lines before the tail is taken. */
const REPLY_SCAN_CHARS = 2_000_000;
/** Lines of one block that are read; the rest are counted as unparsed. */
const BLOCK_LINES_MAX = 400;

/** Characters a reader cannot see and a model can (the set #ledger-slice-command strips). */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu;

export type ItemStatus = 'done' | 'na' | 'notdone' | 'unreported';
export type NoteStatus = 'applied' | 'na' | 'unreported';

/** `answer`: what a TRAP item (`t1`) was answered with, when it used the trap words: `followed` counts as done, `conflicts` as notdone. */
export interface ReceiptItem { id: string; status: ItemStatus; text: string; answer?: 'followed' | 'conflicts' }
export interface ReceiptNote { id: string; status: NoteStatus; text: string }
export interface ReceiptFlag {
  code: ReceiptCode;
  /** One token (targetOf), or `-`. */
  target: string;
  text: string;
  /** The code the agent wrote, when it is not in the closed list and was stored as `other`. Kept for study; never shown. */
  written?: string;
}

export interface ParsedReceipt {
  /** A RECEIPT header line was found. */
  present: boolean;
  /** Present, and at least one line carries a status, or a blocker or flag. A form copied back unfilled is not parsed. */
  parsed: boolean;
  /**
   * Parsed, and it says something about the work: at least one `item` line was
   * read with a status, or a blocker says the work could not be done. A receipt
   * of notes and flags only, or one whose item lines all lack a status word, is
   * `parsed` and not `complete` (run 3: 8 of 39 Haiku receipts).
   */
  complete: boolean;
  /** The run id on the header, or null for `--`. As the agent wrote it: not trusted as a join key. */
  run: string | null;
  /** The block was closed with END. */
  ended: boolean;
  /** A work-order id the receipt echoed on its own line (`order ro-1a2b3c4d`, from `paradigm refactor`). */
  order?: string;
  items: ReceiptItem[];
  notes: ReceiptNote[];
  blockers: ReceiptFlag[];
  flags: ReceiptFlag[];
  /** Non-empty lines of the block that matched nothing. */
  unparsed: number;
  /** Blocker and flag lines whose target is none, -, n/a or empty: dropped, counted as form lines left unfilled. */
  unfilled: number;
  /** Blocker and flag lines that were read from outside the block (above the header, after END, or with no block). */
  loose: number;
  /**
   * Each item's evidence as written, before the 120-character cut: invisibles
   * out, capped at RECEIPT_EVIDENCE_MAX (`cut` when it was). Read by the claims
   * check only (#receipt-claims), so a path is never judged from a cut token.
   * Never stored in a row, never shown.
   */
  evidence: Record<string, { text: string; cut: boolean }>;
}

/** Free text as it may be stored: invisibles out, whitespace collapsed, capped by code point. */
export function cleanReceiptText(value: unknown, max = RECEIPT_TEXT_MAX): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\t\r\n]/g, ' ').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const points = Array.from(text);
  return points.length > max ? points.slice(0, max).join('') : text;
}

/** A token with no space: the only form of agent-written text that may be shown again. */
function cleanToken(value: unknown, alphabet: RegExp, max: number): string {
  if (typeof value !== 'string') return '';
  return Array.from(value.replace(INVISIBLE, '')).filter((c) => alphabet.test(c)).slice(0, max).join('');
}

const TARGET_CHARS = /[A-Za-z0-9#$^!~@._:/-]/;

/** A flag's target: a symbol stays whole, a path becomes its basename (no full path leaves the machine home). */
export function cleanTarget(value: unknown): string {
  if (typeof value !== 'string') return '-';
  let t = value.replace(/\\/g, '/').replace(/^[<([{'"]+|[>)\]}'",;:.]+$/g, '');
  if (t.includes('/') && !/^[#$^!~]/.test(t)) t = t.split('/').filter(Boolean).pop() ?? '';
  return cleanToken(t, TARGET_CHARS, TARGET_MAX) || '-';
}

/** `none`, `n/a`, `-`: an agent filling in an optional line to say there is nothing. */
const NOTHING = /^(?:none|nil|nothing|n\/?a|n\.a\.?|-+|\u2013|\u2014)$/i;

/** File name endings a target may carry: RECEIPT_FILE_EXT (#receipt-claims), one closed list for both readers. */
const FILE_EXT = RECEIPT_FILE_EXT;
/** Host tools an agent may name (their capital letter is how they are told from a word of prose). */
const HOST_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Agent', 'Task', 'ToolSearch', 'Skill', 'TodoWrite', 'SubagentHandback']);
/** First words of a sentence: an agent that skipped the target and went straight to the reason. */
const PROSE_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'it', 'its', 'i', 'we', 'my', 'our', 'you', 'your', 'there', 'here', 'no', 'not', 'none',
  'is', 'are', 'was', 'were', 'be', 'been', 'has', 'have', 'had', 'do', 'does', 'did', 'can', 'cannot', 'could', 'would', 'should', 'will', 'may', 'might', 'must',
  'to', 'in', 'on', 'at', 'of', 'for', 'from', 'with', 'without', 'by', 'as', 'and', 'or', 'but', 'if', 'when', 'while', 'because', 'since', 'after', 'before',
  'some', 'any', 'all', 'both', 'each', 'every', 'one', 'two', 'only', 'also', 'now', 'still', 'see', 'per', 'via', 'new', 'old', 'both',
]);

/**
 * The target of a blocker or flag line, from the token after the code, or
 * null when that token does not look like a target (the caller then stores
 * `-` and leaves the token in the text). A target is ONE token that is:
 *   - a `#symbol` (any of the five prefixes), kept whole;
 *   - a file path: something with a known file ending, a dotfile, or a
 *     folder written with a trailing or leading slash. Stored as its basename;
 *   - a tool name: `paradigm_<name>` (an `mcp__…__` prefix or anything glued
 *     on after the name is dropped, so both install names are one key), a
 *     host tool (`Read`, `Bash`), a snake_case name, or one plain lower-case
 *     word (`vitest`, `diff`, `ui`, an item id such as `o2`) that is not the
 *     first word of a sentence.
 * `canFulfil/shortfalls`, `stock.remove` and `The` are not targets.
 */
export function targetOf(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  let t = token.replace(INVISIBLE, '').replace(/\\/g, '/').replace(/^[<([{'"`]+|[>)\]}'"`,;:.!?]+$/g, '');
  // `src/a.ts:41` names the file
  t = t.replace(/:\d+(?:[-:]\d+)*$/, '');
  if (!t || NOTHING.test(t)) return null;
  if (/^[#$^!~][A-Za-z0-9][A-Za-z0-9_./-]*$/.test(t)) return cleanToken(t, TARGET_CHARS, TARGET_MAX);
  const tool = /^(?:mcp__[A-Za-z0-9_-]+?__)?(paradigm_[a-z0-9]+(?:_[a-z0-9]+)*)/.exec(t);
  if (tool) return tool[1].slice(0, TARGET_MAX);
  const p = t.replace(/^(?:~|[A-Za-z]:)(?=\/)/, '');
  if (/^[A-Za-z0-9_.@/-]+$/.test(p) && (p.includes('/') || p.includes('.'))) {
    const base = p.split('/').filter(Boolean).pop() ?? '';
    const ext = /[^.]\.([A-Za-z0-9]{1,8})$/.exec(base)?.[1].toLowerCase();
    const file = /^\.[A-Za-z][A-Za-z0-9_.-]*$/.test(base) || (ext !== undefined && FILE_EXT.has(ext));
    const folder = /^[A-Za-z0-9_@-][A-Za-z0-9_.@-]*$/.test(base) && (p.endsWith('/') || /^\.{0,2}\//.test(p));
    return file || folder ? cleanToken(base, TARGET_CHARS, TARGET_MAX) || null : null;
  }
  if (HOST_TOOLS.has(t)) return t;
  if (/^(?:mcp__)?[a-z][a-z0-9]*(?:_+[a-z0-9]+)+$/.test(t)) return t.slice(0, TARGET_MAX);
  if (/^[a-z][a-z0-9-]{0,23}$/.test(t) && !PROSE_WORDS.has(t)) return t;
  return null;
}

function normaliseLine(raw: string): string {
  let s = raw.replace(/\t/g, ' ').replace(INVISIBLE, '').trim();
  s = s.replace(/^(?:>\s*)+/, '');
  s = s.replace(/^(?:[-*+\u2022\u00b7]|\d{1,3}[.)])\s+/, '');
  s = s.replace(/^\[[ xX]?\]\s*/, '');
  s = s.replace(/[`*]/g, '');
  s = s.replace(/^#{1,6}\s+/, '');
  return s.trim();
}

const INVISIBLE_ONE = new RegExp(INVISIBLE.source, 'u');

/**
 * An item's evidence with the `*` characters normaliseLine took out put back,
 * for the claims check: a glob (`tests/*.test.ts`) must reach it as a glob, not
 * as the path `tests/.test.ts` (phase 4: 13 truthful receipts failed as
 * `file-missing .test.ts`). `plain` is the end of the normalised line; the end
 * of the raw line holding the same characters, stars and backticks aside, is
 * returned. `plain` itself when the line has no star or the two do not match.
 */
function evidenceWithStars(raw: string, plain: string): string {
  if (!raw.includes('*')) return plain;
  const want = Array.from(plain.replace(/\s+/g, ''));
  const src = Array.from(raw);
  let k = want.length - 1;
  let j = src.length;
  while (k >= 0 && j > 0) {
    const c = src[--j];
    if (c === '*' || c === '`' || /\s/.test(c) || INVISIBLE_ONE.test(c)) continue;
    if (c !== want[k]) return plain;
    k--;
  }
  if (k >= 0) return plain;
  while (j > 0 && src[j - 1] === '*') j--;
  return src.slice(j).join('').replace(/\t/g, ' ').replace(/`/g, '');
}

const HEADER = /^receipt\b\s*:?\s*(\S+)?\s*:?$/i;
const RUN_TOKEN = /^[a-z]{1,3}-[a-z0-9-]{2,24}$/i;

/** A header line is short. Longer lines are not tested: both patterns below backtrack over a long run of spaces (review L6). */
const HEADER_LINE_MAX = 120;

function headerRun(line: string): { run: string | null } | null {
  if (line.length > HEADER_LINE_MAX) return null;
  // The header copied as a form prints it: `RECEIPT <run id or -->`.
  if (/^receipt\s*:?\s*<[^<]{0,40}>$/i.test(line)) return { run: null };
  const m = HEADER.exec(line);
  if (!m) return null;
  const tok = m[1];
  if (tok === undefined || /^-{1,2}$/.test(tok)) return { run: null };
  const bare = tok.replace(/^[<([]+|[>)\]:.,]+$/g, '');
  // The form's placeholder `r-none` is not a run id.
  if (/^r-none$/i.test(bare)) return { run: null };
  // Any other word after RECEIPT is prose ("Receipt below."), not a header.
  return RUN_TOKEN.test(bare) ? { run: bare.toLowerCase() } : null;
}

/** An item id as a brief prints it (`c1`, `t2`, `o10`): the only ids read with no `item` word before them. */
const ITEM_ID_BARE = /^[a-z]\d{1,3}$/;
/** True when the token (or the pair `not done`) is an item status word. */
function isItemStatusWord(tok: string | undefined, next: string | undefined): boolean {
  const w = strip(tok).toLowerCase().replace(/[_-]/g, '');
  return w === 'done' || w === 'na' || w === 'notdone' || w === 'n/a' || w === 'followed' || w === 'conflicts' || (w === 'not' && strip(next).toLowerCase() === 'done');
}

const strip = (tok: string | undefined): string => (tok ?? '').replace(/^[^A-Za-z0-9#$^!~/]+|[^A-Za-z0-9/]+$/g, '');
/** `done | na | notdone`, `applied | na`, `<status>`: a form line nobody filled in. */
const TEMPLATE = /\b(?:done|applied)\s*\|\s*na\b|^\s*[<(]/i;

/**
 * A lone "-", "|" or ":" between the first three fields is a separator a
 * model added (`item c2 - na ...`): dropped there, kept in the free text.
 */
function fieldTokens(tokens: string[]): string[] {
  const out = tokens.slice(0, 1);
  let i = 1;
  for (let need = 2; i < tokens.length && need > 0; i++) {
    if (/^[-\u2013\u2014:|,;]+$/.test(tokens[i])) continue;
    out.push(tokens[i]);
    need--;
  }
  return [...out, ...tokens.slice(i)];
}

function restText(tokens: string[], from: number): string {
  return cleanReceiptText(tokens.slice(from).join(' ').replace(/^[\s\-\u2013\u2014:|,;=>]+/, ''));
}

/**
 * One `blocker` or `flag` line, already split into tokens (token 0 is the
 * kind). `anywhere` is a line outside the block: there only a code of the
 * closed list makes a line (prose starts with "Blocker: I could not…" too).
 * Returns `template` for a form line nobody filled in, `nothing` for a line
 * that says there is nothing to report, null for a line that is not one.
 */
function relayLineOf(line: string, anywhere: boolean): ReceiptFlag | 'template' | 'nothing' | 'unfilled' | null {
  const raw = line.split(/\s+/);
  const tokens = fieldTokens(raw);
  const rawCode = strip(tokens[1]).toLowerCase();
  const rest = tokens.slice(1).join(' ');
  if (TEMPLATE.test(rest) || /<\s*(?:code|target|text|why|what)\s*>/i.test(rest)) return 'template';
  // `blocker` alone, `flag -`: the optional line emptied instead of deleted.
  if (!rawCode) return raw.slice(1).every((w) => NOTHING.test(w.replace(/[.;:,]+$/, ''))) ? 'nothing' : null;
  const known = (RECEIPT_CODES as readonly string[]).includes(rawCode);
  // `flag none`: the optional line filled in to say there is nothing.
  if (!known && NOTHING.test(rawCode)) return 'nothing';
  if (!known && anywhere) return null;
  const code = known ? (rawCode as ReceiptCode) : 'other';
  // A target that is missing, or `none`, `n/a`, `-`, is no target: the line is a form line left unfilled, whatever
  // the reason says after it (a reason with no target is not a report anyone can act on).
  const targetToken = (tokens[2] ?? '').replace(/[.;:,]+$/, '');
  if (targetToken === '' || NOTHING.test(targetToken)) return 'unfilled';
  const target = targetOf(tokens[2]);
  // Not a target: the token is the first word of the reason and stays in the text.
  const text = target !== null ? restText(tokens, 3) : restText(tokens, 2);
  const written = known ? '' : cleanToken(rawCode, /[a-z0-9_-]/, TARGET_MAX);
  return { code, target: target ?? '-', text, ...(written ? { written } : {}) };
}

/**
 * Parse the last RECEIPT block of `text`, and the blocker and flag lines
 * written anywhere else in it. Never throws.
 */
export function parseReceipt(text: unknown): ParsedReceipt {
  const out: ParsedReceipt = { present: false, parsed: false, complete: false, run: null, ended: false, items: [], notes: [], blockers: [], flags: [], unparsed: 0, unfilled: 0, loose: 0, evidence: {} };
  if (typeof text !== 'string' || text.length === 0) return out;
  // One over-long line (a 200 KB evidence line) must not push the header out of the tail that
  // is read: lines are cut to RECEIPT_LINE_MAX first, over a bounded end of the reply.
  const bounded = text.length > REPLY_TAIL_CHARS
    ? text.slice(-REPLY_SCAN_CHARS).replace(/[^\n]{4001,}/g, (m) => m.slice(0, RECEIPT_LINE_MAX))
    : text;
  const rawLines = bounded.slice(-REPLY_TAIL_CHARS).split(/\r?\n/);
  const lines = rawLines.map((l) => normaliseLine(l.length > RECEIPT_LINE_MAX ? l.slice(0, RECEIPT_LINE_MAX) : l));
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const h = headerRun(lines[i]);
    if (h) {
      start = i;
      out.run = h.run;
      break;
    }
  }
  out.present = start >= 0;

  // One (kind, code, target) per message: an agent that writes its blocker at
  // the top of the reply and again in the block said it once.
  const seen = new Map<string, ReceiptFlag>();
  const add = (kind: 'blocker' | 'flag', entry: ReceiptFlag): boolean => {
    // With no target to tell two lines apart, an invented code or the reason does: two `other -` lines are two things.
    const key = `${kind} ${entry.code} ${entry.target.toLowerCase()}${entry.target === '-' ? ` ${entry.written ?? ''} ${entry.text.toLowerCase()}` : ''}`;
    const had = seen.get(key);
    if (had) {
      if (!had.text && entry.text) had.text = entry.text;
      return false;
    }
    seen.set(key, entry);
    (kind === 'blocker' ? out.blockers : out.flags).push(entry);
    return true;
  };

  const items = new Map<string, ReceiptItem>();
  const evidence = new Map<string, { text: string; cut: boolean }>();
  const notes = new Map<string, ReceiptNote>();
  let read = 0;
  let end = lines.length;
  for (let i = start + 1; start >= 0 && i < lines.length; i++) {
    const line = lines[i];
    if (line === '' || /^[~]{3,}|^-{3,}$|^={3,}$/.test(line)) continue;
    if (/^end\.?$/i.test(line)) {
      out.ended = true;
      end = i;
      break;
    }
    if (++read > BLOCK_LINES_MAX) {
      out.unparsed++;
      continue;
    }
    let tokens = fieldTokens(line.split(/\s+/));
    let kind = strip(tokens[0]).toLowerCase();
    // `c1 done: …` with no `item` word (run 3, Haiku): an id of the form the
    // brief prints (one letter, digits) followed by a status word is an item line.
    if (ITEM_ID_BARE.test(kind) && isItemStatusWord(tokens[1], tokens[2])) {
      tokens = ['item', ...tokens];
      kind = 'item';
    }
    if (kind === 'item' || kind === 'note') {
      const id = strip(tokens[1]);
      const okId = kind === 'item' ? /^[A-Za-z][A-Za-z0-9._-]{0,23}$/.test(id) : /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id);
      if (!okId) {
        out.unparsed++;
        continue;
      }
      const after = tokens.slice(2).join(' ');
      let status = strip(tokens[2]).toLowerCase().replace(/[_-]/g, '');
      let from = 3;
      if (status === 'not' && strip(tokens[3]).toLowerCase() === 'done') {
        status = 'notdone';
        from = 4;
      }
      if (status === 'n/a' || status === 'n.a') status = 'na';
      // A trap item is answered `followed | na | conflicts` (review M1): counted as done and notdone.
      let answer: 'followed' | 'conflicts' | undefined;
      if (kind === 'item' && /^t\d{1,3}$/i.test(id) && (status === 'followed' || status === 'conflicts')) {
        answer = status;
        status = status === 'followed' ? 'done' : 'notdone';
      }
      const unfilled = after.trim() === '' || TEMPLATE.test(after);
      if (kind === 'item') {
        if (unfilled) items.set(id.toLowerCase(), { id: id.toLowerCase(), status: 'unreported', text: '' });
        else if (status === 'done' || status === 'na' || status === 'notdone') {
          const full = cleanReceiptText(evidenceWithStars(rawLines[i].slice(0, RECEIPT_LINE_MAX), tokens.slice(from).join(' ')).replace(/^[\s\-\u2013\u2014:|,;=>]+/, ''), RECEIPT_EVIDENCE_MAX + 1);
          const cut = Array.from(full).length > RECEIPT_EVIDENCE_MAX;
          items.set(id.toLowerCase(), { id: id.toLowerCase(), status, text: restText(tokens, from), ...(answer ? { answer } : {}) });
          evidence.set(id.toLowerCase(), { text: cut ? Array.from(full).slice(0, RECEIPT_EVIDENCE_MAX).join('') : full, cut });
        } else out.unparsed++;
      } else {
        if (unfilled) notes.set(id, { id, status: 'unreported', text: '' });
        else if (status === 'applied' || status === 'na') notes.set(id, { id, status, text: restText(tokens, from) });
        else out.unparsed++;
      }
      continue;
    }
    // `order ro-1a2b3c4d`: the id of the work order this receipt answers (`paradigm refactor`). A token, nothing else.
    if (kind === 'order') {
      const tok = strip(tokens[1]).toLowerCase();
      if (/^ro-[0-9a-f]{8}$/.test(tok) && tokens.length <= 2) out.order = tok;
      else out.unparsed++;
      continue;
    }
    if (kind === 'blocker' || kind === 'flag') {
      const entry = relayLineOf(line, false);
      // The form prints both optional lines: one left as printed, or filled in with "none", is not a line that failed to parse.
      if (entry === null) out.unparsed++;
      else if (entry === 'unfilled') out.unfilled++;
      else if (typeof entry === 'object') add(kind, entry);
      continue;
    }
    out.unparsed++;
  }

  // Outside the block. A quoted line (`> …`) is someone else's words and is left alone.
  for (let i = 0; i < lines.length; i++) {
    if (start >= 0 && i >= start && i <= end) continue;
    const line = lines[i];
    if (line.length < 8 || line.length > 2000 || /^\s*>/.test(rawLines[i])) continue;
    if (!/^(?:blocker|flag)\b/i.test(line)) continue;
    const kind = strip(line.split(/\s+/, 1)[0]).toLowerCase();
    if (kind !== 'blocker' && kind !== 'flag') continue;
    const entry = relayLineOf(line, true);
    if (entry === 'unfilled') out.unfilled++;
    else if (entry && typeof entry === 'object' && add(kind, entry)) out.loose++;
  }

  out.items = [...items.values()];
  for (const i of out.items) {
    const e = evidence.get(i.id);
    if (e && i.status !== 'unreported') out.evidence[i.id] = e;
  }
  out.notes = [...notes.values()];
  const itemRead = out.items.some((i) => i.status !== 'unreported');
  out.parsed = out.blockers.length > 0 || out.flags.length > 0 || itemRead || out.notes.some((n) => n.status !== 'unreported');
  out.complete = out.parsed && (itemRead || out.blockers.length > 0);
  return out;
}

// ── The form and the one question ──

/** The form's text is #receipt-form's: the code meanings, the code lines, the two optional lines and the target rule. */
export const RECEIPT_CODE_MEANINGS = RECEIPT_FORM_CODE_MEANINGS;
export const RECEIPT_CODE_LINES = RECEIPT_FORM_CODE_LINES;
export const RECEIPT_FORM_OPTIONAL = RECEIPT_FORM_OPTIONAL_LINES;
export const RECEIPT_TARGET_RULE = RECEIPT_FORM_TARGET_RULE;

const ASK_TAIL = (form: readonly string[]): string[] => [
  'The blocker and flag lines are optional: delete each one you do not need, or fill it in and keep it above END. A blocker line is the right answer when you could not do the work.',
  `${RECEIPT_TARGET_RULE} <code> is one of:`,
  ...RECEIPT_CODE_LINES,
  ...form,
];
/** The form the ask prints when the run was handed none: one item line, with its status choices. */
const ASK_FORM_DEFAULT: readonly string[] = receiptFormLines();

/**
 * The one question, for a reply with no receipt (`none`) or with a receipt in
 * which no item line carried a status (`incomplete`). `form` is the run's own
 * pre-printed form when its start brief recorded one (ids only, built by
 * #brief-start from fixed words), else the one-item form.
 */
export function receiptAskText(kind: 'none' | 'incomplete' = 'none', form: readonly string[] = ASK_FORM_DEFAULT): string {
  const head = kind === 'incomplete'
    ? [
        'Paradigm: your receipt had no item line with a status word, so it has not been handed over yet. You are asked once.',
        'Send your full report again, complete (the coordinator will see only your next reply), and end it with the form below: on each item line replace <done | na | notdone> with ONE of those words, then the evidence or the reason.',
        'Example of a filled line: item c1 done src/orders/allocation.ts',
      ]
    : [
        'Paradigm: your reply had no receipt, so it has not been handed over yet. You are asked once.',
        'Send your full report again, complete (the coordinator will see only your next reply), and end it with the RECEIPT form from your instructions, filled in.',
        'If your instructions have no form, use the one below: one line per thing you were asked to do, status done | na | notdone, then the evidence or the reason.',
      ];
  return [...head, ...ASK_TAIL(form)].join('\n');
}

export const RECEIPT_ASK_TEXT = receiptAskText();

// ── Ingest ──

export type ReceiptEvent = 'subagent-stop' | 'handback' | 'post-agent';
/**
 * `incomplete`: a receipt was read and says nothing about the work (no item
 * line with a status, no blocker). It is not `parsed`: no credit, and the one ask.
 */
export type ReceiptState = 'parsed' | 'incomplete' | 'unparsed' | 'none' | 'unread';

export interface IngestInput {
  event: ReceiptEvent;
  /** The host session id. Written to agent-runs (machine home) and to session file names only. */
  sessionId: string;
  agentId: string;
  agentType: string;
  model: string;
  /** SubagentStop: the host says a stop hook already blocked this stop. */
  stopHookActive: boolean;
  /** The agent's final text, or null when the event carried none. */
  text: string | null;
  /**
   * Tool calls this agent run made, its hand-back call not counted; null or
   * absent when the event does not say. PostToolUse(Agent) carries it
   * (`tool_response.totalToolUseCount`).
   */
  toolCalls?: number | null;
  /** The agent's own transcript (SubagentStop's `agent_transcript_path`): read for tool-call records only, never for the reply. */
  transcriptPath?: string;
  /** The folder the agent worked in, from the hook input. Read only to find a path a receipt names relative to it; never outside the root. */
  cwd?: string;
}

/** Tool calls are counted up to here: the rule only asks "none, or some". */
const TOOL_COUNT_MAX = 50;
/** Bytes of a transcript read for the count. A run with no tool call has a transcript of a few KB. */
const TRANSCRIPT_READ_MAX = 8 * 1024 * 1024;
const TOOL_USE = /"type":"tool_use","id":"[^"]{1,80}","name":"([^"]{1,120})"/g;

/** The tool calls of the records written at or after `sinceSec`, from the end of the transcript. A record with no readable time is counted. */
function countToolCallsSince(file: string, sinceSec: number): number | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, TRANSCRIPT_READ_MAX);
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, size - length);
    let count = 0;
    let mentioned = false;
    let matched = false;
    for (const line of buf.toString('latin1', 0, n).split('\n')) {
      if (!line.includes('"tool_use"')) continue;
      // the record's own time is written after its message, so it is the last one on the line
      const at = line.lastIndexOf('"timestamp":"');
      const ms = at < 0 ? NaN : Date.parse(line.slice(at + 13, at + 13 + 24));
      if (Number.isFinite(ms) && Math.floor(ms / 1000) < sinceSec) continue;
      mentioned = true;
      for (const m of line.matchAll(TOOL_USE)) {
        matched = true;
        if (m[1] !== 'SubagentHandback') count++;
      }
    }
    if (!matched && mentioned) return null;
    return Math.min(count, TOOL_COUNT_MAX);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* nothing to do */ }
    }
  }
}

/**
 * How many tool calls an agent run made, from its transcript: the
 * `{"type":"tool_use",…,"name":…}` records, the hand-back call left out (in
 * auto mode every run ends with one). Only that record shape is looked for,
 * never the reply: what an agent wrote is a JSON string, where a quote is
 * written `\"`, so its text cannot add a record.
 * Returns null when the file cannot be read or is not a `.jsonl`, and when
 * the transcript holds the words `"tool_use"` but the strict record shape
 * matched nothing (the host changed its key order: the count is unknown, not
 * zero). Unknown is never taken for "none".
 * `sinceSec`: a resumed agent appends to the same transcript, so only the
 * records written at or after its resume are this return's work.
 */
export function countAgentToolCalls(file: string | undefined | null, sinceSec: number | null = null): number | null {
  if (!file || !path.isAbsolute(file) || !file.endsWith('.jsonl')) return null;
  if (sinceSec !== null) return countToolCallsSince(file, sinceSec);
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    let count = 0;
    let carry = '';
    let total = 0;
    let matched = false;
    let mentioned = false;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      total += n;
      const chunk = carry + buf.toString('latin1', 0, n);
      TOOL_USE.lastIndex = 0;
      let last = 0;
      for (let m = TOOL_USE.exec(chunk); m; m = TOOL_USE.exec(chunk)) {
        matched = true;
        if (m[1] !== 'SubagentHandback') count++;
        last = TOOL_USE.lastIndex;
      }
      if (!mentioned && /"tool_use"/.test(chunk)) mentioned = true;
      if (count >= TOOL_COUNT_MAX || total >= TRANSCRIPT_READ_MAX) break;
      // a record cut by the chunk edge is matched with the next chunk
      carry = chunk.slice(Math.max(last, chunk.length - 400));
    }
    if (!matched && mentioned) return null;
    return Math.min(count, TOOL_COUNT_MAX);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* nothing to do */ }
    }
  }
}

/** Where the host keeps a subagent's transcript, from the session's own: `<dir>/<session>.jsonl` -> `<dir>/<session>/subagents/agent-<agent_id>.jsonl`. */
function agentTranscriptOf(p: Obj, agentId: string): string | undefined {
  if (typeof p.agent_transcript_path === 'string' && p.agent_transcript_path) return p.agent_transcript_path;
  const main = typeof p.transcript_path === 'string' ? p.transcript_path : '';
  if (!agentId || !main.endsWith('.jsonl')) return undefined;
  return path.join(main.slice(0, -'.jsonl'.length), 'subagents', `agent-${agentId}.jsonl`);
}

const idOf = (v: unknown): string => cleanToken(v, /[A-Za-z0-9_-]/, 80);
const typeOf = (v: unknown): string => cleanToken(v, /[A-Za-z0-9:._-]/, 80);
const modelOf = (v: unknown): string => cleanToken(v, /[A-Za-z0-9._:-]/, 60);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});

/**
 * Read a hook's stdin object. Returns null when it is not one of the three
 * events, or is a background launch acknowledgement (`async_launched` is not
 * a reply).
 */
export function hookPayloadToInput(payload: unknown, event?: string): IngestInput | null {
  const p = obj(payload);
  const hookEvent = typeof p.hook_event_name === 'string' ? p.hook_event_name : '';
  const tool = typeof p.tool_name === 'string' ? p.tool_name : '';
  let ev: ReceiptEvent | null = event === 'subagent-stop' || event === 'handback' || event === 'post-agent' ? event : null;
  if (!ev) {
    if (hookEvent === 'SubagentStop') ev = 'subagent-stop';
    else if (hookEvent === 'PreToolUse' && tool === 'SubagentHandback') ev = 'handback';
    else if (hookEvent === 'PostToolUse' && (tool === 'Agent' || tool === 'Task')) ev = 'post-agent';
  }
  if (!ev) return null;
  const base = { event: ev, sessionId: idOf(p.session_id), stopHookActive: p.stop_hook_active === true };
  if (ev === 'subagent-stop' || ev === 'handback') {
    const agentId = idOf(p.agent_id);
    const transcript = agentTranscriptOf(p, agentId);
    const message = ev === 'handback' ? obj(p.tool_input).message : p.last_assistant_message;
    const cwd = typeof p.cwd === 'string' && p.cwd.length <= 1000 ? p.cwd : '';
    return { ...base, agentId, agentType: typeOf(p.agent_type), model: modelOf(p.model), text: typeof message === 'string' ? message : null, ...(transcript ? { transcriptPath: transcript } : {}), ...(cwd ? { cwd } : {}) };
  }
  const tr = p.tool_response;
  const r = obj(tr);
  if (r.status === 'async_launched' || r.isAsync === true) return null;
  let text: string | null = null;
  const handback = obj(r.handbackReport).text;
  if (typeof handback === 'string') text = handback;
  else if (Array.isArray(r.content)) {
    const parts = r.content.map((c) => obj(c).text).filter((t): t is string => typeof t === 'string');
    if (parts.length > 0) text = parts.join('\n');
  } else if (typeof r.content === 'string') text = r.content;
  else if (typeof tr === 'string') text = tr;
  const used = r.totalToolUseCount;
  return {
    ...base,
    agentId: idOf(r.agentId),
    agentType: typeOf(r.agentType) || typeOf(obj(p.tool_input).subagent_type),
    model: modelOf(r.resolvedModel),
    text,
    // the host's own count; it leaves the hand-back call out
    ...(typeof used === 'number' && Number.isFinite(used) && used >= 0 ? { toolCalls: Math.floor(used) } : {}),
  };
}

/**
 * An agent whose definition Paradigm owns, and so carries the receipt form:
 * the `paradigm:*` plugin agents. Only these are asked for a missing receipt,
 * need a parsed one for credit, and count in receipt liveness. Any other team
 * agent (a user-global one such as atelier-mika, a hand-written project
 * agent) has its own protocol: it is never blocked. Phase 4's generated
 * project and home agents will carry a marker line and join this test.
 * The same rule in shell: `paradigm:?*` in the two agent-return hooks.
 */
export function isParadigmOwnedAgent(agentType: string): boolean {
  return /^paradigm:.+/.test(agentType);
}

const TIERS = ['haiku', 'sonnet', 'opus', 'fable'] as const;
/** The tier a model id names, or `unknown`. */
export function tierOf(model: string): string {
  const m = model.toLowerCase();
  return TIERS.find((t) => m.includes(t)) ?? 'unknown';
}
function nextTier(tier: string): string | null {
  const i = (TIERS as readonly string[]).indexOf(tier);
  return i >= 0 && i < TIERS.length - 1 ? TIERS[i + 1] : null;
}

export interface AgentRunRow {
  timestamp: string;
  /** Random id minted by ingest, one per agent run; the join key in note-use and flags. */
  run: string;
  /** Host session id. This file is the only place it is written. */
  session?: string;
  agent_id?: string;
  agent_type: string;
  model?: string;
  tier: string;
  event: ReceiptEvent | 'hook-fallback';
  /** 1 for the first return of a run, 2 for the return after the one question. */
  attempt: number;
  /** This return was answered with the one question. */
  asked: boolean;
  receipt: {
    state: ReceiptState;
    present: boolean;
    parsed: boolean;
    unparsed: number;
    ended: boolean;
    /** The run id the agent wrote on its header, when it wrote one. */
    claimed_run?: string;
    /** The receipt named a run other than the one bound to this agent when it started; the bound one was used. */
    run_mismatch?: boolean;
    /** The work-order id the receipt echoed (`paradigm refactor`). */
    order?: string;
    items: { done: number; na: number; notdone: number; unreported: number };
    /** The same items by kind (`trap` tN, `obligation` oN, `role` cN, `other`) and status. Absent when the receipt had no item line. */
    by_kind?: Record<string, Record<string, number>>;
    notes: number;
    /** Blocker and flag lines read from outside the block. Absent when none. */
    loose?: number;
  };
  /** Tool calls the run made (hand-back not counted, capped at 50). Absent when the event did not say. */
  tools?: number;
  /**
   * Why a return that would otherwise be asked or credited was not:
   * `no-work` the run made no tool call (a question answered from context: not asked, not a gap, not a delegation);
   * `open-blocker` the session has an unresolved blocker from a Paradigm agent and this return carried no receipt.
   */
  reason?: 'no-work' | 'open-blocker' | 'claim-failed' | 'brief-wrong';
  /**
   * What the `done` items could be held to (#receipt-claims): `checked` claims
   * a machine check ran on, of which `held` passed and `failed` did not;
   * `unverifiable` the ones nothing could be said about (a trap item, prose, a
   * command not seen in the transcript).
   */
  claims: ClaimCounts;
  /** The failed claims: item id, a closed code, a file basename. Absent when none. */
  claims_failed?: ClaimFailure[];
  blockers: number;
  flags: number;
  /** A `blocker needs-tier` line: the item or target it named. */
  way_up?: { target: string };
  /** False for a team agent whose definition Paradigm does not own: never asked, credited on a non-empty reply, left out of receipt liveness. */
  owned: boolean;
  /** What was delivered to this run before and at its writes (9.0 phase 2). Absent on a row with no agent id. */
  brief?: RunBrief;
  /** The notes handed to this run (#note-index) and what its receipt said of them. Absent when none was delivered. */
  notes?: { delivered: string[]; applied: number; na: number; unreported: number };
  ingest_ms?: number;
}

/**
 * The briefs of one agent run, read from the run's log
 * (<session>.<agent_id>.briefs, written by the team-gate hook) and from the
 * start brief its receipt names.
 */
export interface RunBrief {
  /** The start brief's run id, when the receipt's first line carried one this session handed to this agent type. Then it is also the row's `run`. */
  start_run?: string;
  /** The channels that delivered a brief to this run: start, read, edit, bash. */
  channels: Array<'start' | 'read' | 'edit' | 'bash'>;
  /** Files whose brief was delivered, by any channel. */
  files: number;
  /** Characters of brief text delivered. */
  chars: number;
  /** Source files this run wrote for the first time (seen by the edit hook, or by the bash hook until its push was spent). */
  written: number;
  /** Of those, the files whose brief was delivered before the write. */
  before_write: number;
  /** The index as the deliveries saw it: `absent` when there is none now, `stale` when any delivery was of a file changed after the scan, else `fresh`. */
  index: BriefIndexState;
}

const BRIEF_CHANNELS = ['start', 'read', 'edit', 'bash'] as const;

/** Read a run's brief log. Lines: `<read|none|edit|bash|start> <chars> <state> <key>`, `write <1|0> <channel> <key>`, `stale 0 stale <key>`. */
export function readRunBrief(rootDir: string, sessionId: string, agentId: string, start: { run: string; files: string[]; chars: number } | null): RunBrief {
  const channels = new Set<(typeof BRIEF_CHANNELS)[number]>();
  const delivered = new Set<string>(start?.files ?? []);
  let chars = start?.chars ?? 0;
  let written = 0;
  let before = 0;
  let stale = false;
  if (start) channels.add('start');
  try {
    const file = sessionStateFile(path.resolve(rootDir), sessionId || 'nosid', `${agentId}.briefs`);
    for (const line of fs.readFileSync(file, 'utf8').split('\n').slice(0, 2000)) {
      const [word, a, b, key] = line.split(' ');
      if (!key) continue;
      if (word === 'write') {
        written++;
        if (a === '1') before++;
      } else if (word === 'read' || word === 'none' || word === 'edit' || word === 'bash' || word === 'start') {
        channels.add(word === 'none' ? 'read' : word);
        // A file counts once; a `start` line repeats what the start brief's own record already counted.
        if (!delivered.has(key)) {
          delivered.add(key);
          chars += Number(a) || 0;
        }
        if (b === 'stale') stale = true;
      } else if (word === 'stale') {
        stale = true;
      }
    }
  } catch {
    // no log: no hook delivered a brief to this run and it wrote no source file the hooks saw
  }
  return {
    ...(start ? { start_run: start.run } : {}),
    channels: BRIEF_CHANNELS.filter((c) => channels.has(c)),
    files: delivered.size,
    chars,
    written,
    before_write: before,
    index: !readBriefIndexHeader(rootDir) ? 'absent' : stale ? 'stale' : 'fresh',
  };
}

/**
 * One row of note-use (user home, per repo; #note-use). `note_home` and
 * `trigger` come from the run's delivery log. `delivered: false` marks a
 * `note` line for an id that was not handed to this run: kept, counted by nothing.
 */
export interface NoteUseRow {
  timestamp: string;
  run: string;
  note: string;
  note_home?: 'repo' | 'user';
  agent: string;
  result: NoteStatus;
  /** The kind of trigger that fired: file, symbol, situation, medium. */
  trigger?: string;
  reason?: string;
  delivered?: false;
}
/** Codes only Paradigm raises: never printed in a form, never read from a receipt (an agent that writes one gets `other`). */
export const SYSTEM_FLAG_CODES = ['claim-failed'] as const;
export type SystemFlagCode = (typeof SYSTEM_FLAG_CODES)[number];

export interface FlagRow {
  timestamp: string;
  run: string;
  agent_type: string;
  code: ReceiptCode | SystemFlagCode;
  target: string;
  text: string;
  severity: 'blocker' | 'drawback';
  /** `ingest`: raised by receipt ingest (a failed claim), not written by the agent. Absent on an agent's own line. */
  source?: 'ingest';
  /** The code as the agent wrote it, when it was outside the closed list and stored as `other`. For study; the relay never shows it. */
  written_code?: string;
}

export interface IngestResult {
  state: ReceiptState;
  run: string;
  /** This call answered with the one question. */
  asked: boolean;
  /** One line of hook JSON for stdout (the SubagentStop block), or null. Fixed text only. */
  output: string | null;
  /** Lines queued for the coordinator. Fixed words, agent type, run id, code and target token only. */
  pending: string[];
  /** The delegation is credited: the run did something, sent no blocker, and (a Paradigm agent) its receipt parsed. */
  credited: boolean;
  /** Why not, when the reason is one of the rules of AgentRunRow.reason. */
  reason?: 'no-work' | 'open-blocker' | 'claim-failed' | 'brief-wrong';
  /** The claims this call judged. */
  claims?: ClaimCounts;
  /** Nothing was written: an earlier event already ingested this run, or the event carried no receipt and is not the place to ask. */
  skipped: boolean;
}

export interface IngestOptions extends PathForOptions {
  now?: Date;
  /** False: never ask (PARADIGM_RECEIPT_ASK=off). A missing receipt is recorded and left. */
  ask?: boolean;
}

/** A state file of the session, in the machine home (#session-state). Null with no home directory. */
function judgeFile(root: string, sessionId: string, name: string, opts: PathForOptions): string | null {
  try {
    return sessionStateFile(root, sessionId || 'nosid', name, opts);
  } catch {
    return null;
  }
}

/** `<state> <run> <asked> <credit|hold> <why>` on one line, so a shell hook reads it with `read` (_pm_receipt_state). `<why>` is `no-work`, `open-blocker`, `blocker` or `-`. */
function stateFile(root: string, input: IngestInput, opts: PathForOptions = {}): string | null {
  if (!input.agentId || !/^[A-Za-z0-9_-]{1,80}$/.test(input.agentId)) return null;
  return judgeFile(root, input.sessionId, `${input.agentId}.receipt`, opts);
}

export function readReceiptState(file: string | null): { state: ReceiptState; run: string; asked: number; credited: boolean } | null {
  if (!file) return null;
  try {
    const [state, run, asked, credit] = fs.readFileSync(file, 'utf8').trim().split(/\s+/);
    if (state !== 'parsed' && state !== 'incomplete' && state !== 'unparsed' && state !== 'none' && state !== 'unread') return null;
    return { state, run: /^r-[0-9a-f]{8}$/.test(run ?? '') ? run : '', asked: asked === '1' ? 1 : 0, credited: credit === 'credit' };
  } catch {
    return null;
  }
}

function writeState(file: string | null, state: ReceiptState, run: string, asked: number, credited: boolean, why: string): void {
  if (!file) return;
  try {
    safeMkdirAt(path.dirname(file), { mode: 0o700 });
    writeStateFile(file, `${state} ${run} ${asked} ${credited ? 'credit' : 'hold'} ${why}\n`);
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not write the receipt state file', { error: (err as Error).message });
  }
}

/** A line for the coordinator may hold these characters only; the shell hook checks the same set before printing. */
export const PENDING_LINE = /^[A-Za-z0-9 .,:;()#$^!~_/@=+-]{1,240}$/;

/**
 * The coordinator's line for a `brief-wrong` or `waiting-on` blocker or flag:
 * fixed words, the agent, the run and the code's one target token. It never
 * says the work is not done: these codes keep the credit.
 */
function creditKeepingLine(agent: string, run: string, f: ReceiptFlag, credited: boolean): string {
  if (f.code === 'brief-wrong') return `BRIEF-WRONG from ${agent} (${run}): ${f.target}. The brief or its items are for another task${credited ? '; the work is credited and nothing is held' : ''}.`;
  return `WAITING-ON from ${agent} (${run}): ${f.target}. ${credited ? 'The work is done; a' : 'A'} check waits on ${f.target}, which another agent is producing.`;
}

/**
 * The coordinator's line for one failed claim. Fixed words, the item id and a
 * file basename. At a level where the Stop hook will not hold the turn for it
 * (`clause`, from claimsStopHold) the line says so. A pending line may have 240
 * characters and a longer one is dropped whole, so the line is the first of
 * these that fits: the full words, shorter words, then without the file name.
 * The clause and the item id are the last things to go.
 */
export function claimFailedLine(agent: string, run: string, f: ClaimFailure, clause: string): string {
  const said = `CLAIM FAILED from ${agent} (${run}): item ${f.item} says done and ${CLAIM_FAIL_TEXT[f.code]}`;
  const head = `${said} (${f.target}).`;
  const waive = `paradigm receipt waive ${run} --reason why`;
  const lines = clause
    ? [
        `${head} Not credited; ${clause}. Re-delegate, or: ${waive}`,
        `${head} Not credited; ${clause}. Or: ${waive}`,
        `${said}. Not credited; ${clause}. Or: ${waive}`,
        `${said}. Not credited; ${clause}.`,
      ]
    : [`${head} The delegation is not credited. Re-delegate, or: ${waive}`, `${said}. The delegation is not credited. Re-delegate, or: ${waive}`];
  return lines.find((l) => l.length <= 240) ?? lines[lines.length - 1];
}

function queuePending(root: string, sessionId: string, lines: string[], opts: PathForOptions = {}): string[] {
  const safe = lines.filter((l) => PENDING_LINE.test(l));
  if (safe.length === 0 || !sessionId) return safe;
  try {
    appendStateFile(path.join(ensureSessionStateDir(root, sessionId, opts), 'pending'), safe.join('\n') + '\n', { root: root });
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not queue lines for the coordinator', { error: (err as Error).message });
  }
  return safe;
}

/**
 * The orchestration gate's credit: a parsed receipt from a team agent. Since
 * 9.0 this is the ONLY writer of the marker in TypeScript: a task settling, a
 * debrief and a journal entry write none. The delegation hook's fallback
 * writes the same payload shape when the CLI cannot be reached.
 */
function creditDelegation(root: string, input: IngestInput, run: string, timestamp: string, opts: PathForOptions = {}): void {
  try {
    const payload = { timestamp, type: 'orchestrated', verdicts: 1, source: 'delegation', subagent: input.agentType, receipt: run, ...(input.sessionId ? { session: input.sessionId } : {}) };
    const file = input.sessionId ? sessionStateFile(root, input.sessionId, 'orchestrated', opts) : sharedOrchestratedFile(root, opts);
    safeMkdirAt(path.dirname(file), { root: root, mode: 0o700 });
    writeStateFile(file, JSON.stringify(payload) + '\n', { root: root });
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not write the delegation credit', { error: (err as Error).message });
  }
}

/**
 * The session's unresolved blockers from Paradigm agents: one line each,
 * `<agent type> <run> <code> <target>`, in <session>.blockers. While the file
 * has a line, a return with no receipt credits nothing (ingestReceipt, and
 * the delegation hook's own fallback reads the same file).
 */
const blockersFile = (root: string, sessionId: string, opts: PathForOptions = {}): string => sessionStateFile(root, sessionId || 'nosid', 'blockers', opts);

function readOpenBlockers(root: string, sessionId: string, opts: PathForOptions = {}): string[] {
  try {
    return fs.readFileSync(blockersFile(root, sessionId, opts), 'utf8').split('\n').filter((l) => /^[A-Za-z0-9:._-]+ r-[0-9a-z-]+ [a-z-]+ \S+$/.test(l));
  } catch {
    return [];
  }
}

function writeOpenBlockers(root: string, sessionId: string, lines: string[], opts: PathForOptions = {}): void {
  try {
    const file = blockersFile(root, sessionId, opts);
    if (lines.length === 0) removeStateFile(file, { root: root });
    else {
      safeMkdirAt(path.dirname(file), { root: root, mode: 0o700 });
      writeStateFile(file, lines.join('\n') + '\n', { root: root });
    }
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not write the open blockers of the session', { error: (err as Error).message });
  }
}

function tryAppend(what: Parameters<typeof appendLearningRows>[0], root: string, rows: object[], opts: PathForOptions): void {
  if (rows.length === 0) return;
  try {
    appendLearningRows(what, root, rows, opts);
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not append rows', { artifact: what, error: (err as Error).message });
  }
}

/**
 * Ingest one agent return. Writes the run row (machine home), note-use and
 * flags rows (user home, per repo), the per-run state file, the delegation
 * credit on a parsed receipt, and the lines the coordinator is owed.
 *
 * A reply with no receipt is recorded as `none` and, at SubagentStop only,
 * only for an agent Paradigm owns (isParadigmOwnedAgent) and only when the
 * run made at least one tool call (countAgentToolCalls; a run that made none
 * is recorded with `reason: no-work`, is not asked, is not a gap and is not
 * credited), answered once with RECEIPT_ASK_TEXT as a block. Paradigm's own cap is one
 * per agent run: the per-run state file, and the host's `stop_hook_active`
 * when that file could not be written. The hand-back tool call is never
 * denied.
 */
export function ingestReceipt(rootDir: string, input: IngestInput, opts: IngestOptions = {}): IngestResult {
  const started = Date.now();
  const root = path.resolve(rootDir);
  const timestamp = (opts.now ?? new Date()).toISOString();
  const file = stateFile(root, input, opts);
  const prev = readReceiptState(file);
  const receipt = parseReceipt(input.text);
  // A start brief hands an agent its run id. The run of THIS agent is the one
  // bound to its id when it started (boundStartRun): that one is used whatever
  // the receipt's header says, a header of `--` included, so a receipt cannot
  // be credited to the run of another agent of the same type (review I2).
  // With no binding (the SubagentStart hook did not run), a claimed id this
  // session handed to this agent type is kept, as before. Any other claimed
  // id stays `claimed_run` only.
  const bound = input.agentId ? boundStartRun(root, input.sessionId, input.agentId, input.agentType, opts) : null;
  const startRun = bound ?? receipt.run;
  const start = startRun ? startBriefOf(root, input.sessionId, startRun, input.agentType, opts) : null;
  const runMismatch = bound !== null && receipt.run !== null && receipt.run !== bound;
  const run = (start && startRun) || prev?.run || `r-${randomBytes(4).toString('hex')}`;
  // The same-work rule (#receipt-claims sameWork): a run's files are its start brief's and its own write log's, and its agent id
  // comes from its agent-runs row (the one record of which agent a run was). Read per run; nothing new is recorded.
  const workFrom = (r: string, agentId: string | null): RunWork => {
    const items = startItemsOf(root, input.sessionId, r, opts);
    // The brief's covered files and the run's own write log (not taskFiles: a prompt names shared files, like CLAUDE.md, that unrelated runs share).
    return { run: r, agentId, files: new Set([...(items?.files ?? []), ...writtenBy(root, input.sessionId, agentId)]) };
  };
  const workOfRun = (r: string): RunWork => {
    const rows = readLearningRows<AgentRunRow>('agent-runs', root, opts).filter((x) => x.run === r && x.session === input.sessionId);
    const a = rows.length > 0 ? rows[rows.length - 1].agent_id : undefined;
    return workFrom(r, typeof a === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(a) ? a : null);
  };
  const skip = (state: ReceiptState): IngestResult => ({ state, run, asked: false, output: null, pending: [], credited: prev?.credited ?? false, skipped: true });
  // The mark of a background launch (written by the delegation hook) goes at
  // EVERY final stop of the run, credited or not (review B1): while one is
  // left, the Stop hook takes the agent for still running and only advises.
  const asyncMark = input.agentId && /^[A-Za-z0-9_-]{1,80}$/.test(input.agentId) ? judgeFile(root, input.sessionId, `${input.agentId}.async`, opts) : null;
  const clearAsync = (): boolean => {
    if (!asyncMark) return false;
    try {
      if (!fs.existsSync(asyncMark)) return false;
      removeStateFile(asyncMark, { root: rootDir });
      return true;
    } catch {
      return false;
    }
  };
  // A background agent: PostToolUse(Agent) ran at launch and will not run again, so its credited funnel row is written at its final
  // stop, by whichever event ends the run. The mark is removed first, so one leg writes one row.
  const creditBackground = (receiptState: 'parsed' | 'none'): void => {
    tryAppend('team-funnel', root, [{ timestamp, type: 'delegation', source: 'receipt-ingest', subagent: input.agentType || 'agent', credited: true, receipt: receiptState, ...(input.sessionId ? { session: input.sessionId } : {}) }], opts);
  };
  // The receipt came in the hand-back call before this stop: it was judged there, and the run ends here.
  if (input.event === 'subagent-stop' && prev?.state === 'parsed' && clearAsync() && prev.credited) creditBackground('parsed');

  // One run, one parsed receipt: a later event of the same run adds nothing.
  if (prev?.state === 'parsed') return skip('parsed');
  // A fallback event after the host already delivered this run's stop.
  if (input.event === 'post-agent' && prev) return skip(prev.state);

  // The hand-back call is read, never judged: with no complete receipt in it, SubagentStop decides.
  if (input.event === 'handback' && !receipt.complete) return skip(prev?.state ?? 'none');

  const state: ReceiptState = receipt.complete ? 'parsed' : receipt.parsed ? 'incomplete' : receipt.present ? 'unparsed' : 'none';
  const alreadyAsked = (prev?.asked ?? 0) >= 1 || input.stopHookActive;
  const owned = isParadigmOwnedAgent(input.agentType);
  // Did the run DO something: at least one tool call. Unknown (no count on the
  // event and no transcript to read) is taken as yes, the rule before 9.0.
  // After a resume only the calls made since then count, except for the first complete receipt of an agent: it may have been
  // resumed just to send it, and the work before the resume was never judged.
  const resumedAt = file && input.agentId ? resumeEpochOf(path.join(path.dirname(file), `started.${input.agentId}`)) : null;
  const judgedBefore = (): boolean => readLearningRows<AgentRunRow>('agent-runs', root, opts).some((x) => x.agent_id === input.agentId && x.session === input.sessionId && x.receipt?.state === 'parsed');
  const since = resumedAt !== null && receipt.complete && !judgedBefore() ? null : resumedAt;
  const tools = typeof input.toolCalls === 'number' ? input.toolCalls : countAgentToolCalls(input.transcriptPath, since);
  const worked = tools === null || tools > 0;
  // The ask: a Paradigm agent whose run did something and sent no receipt. A
  // question answered from context is not asked (15 of 15 such returns were, in
  // the phase 1 measurement, at about 15,000 input-side tokens each).
  const ask = owned && worked && !receipt.complete && input.event === 'subagent-stop' && !alreadyAsked && opts.ask !== false;
  const tier = tierOf(input.model);
  const agent = input.agentType || 'agent';
  const count = (s: ItemStatus): number => receipt.items.filter((i) => i.status === s).length;
  const wayUp = receipt.blockers.find((b) => b.code === 'needs-tier');
  // The blockers that say the work is not done. Only these hold the credit and the session.
  const holding = receipt.blockers.filter(withholds);

  // The credit is per delegation and needs work. A blocker withholds it: the
  // work is not done. An owned agent needs a parsed receipt. Any other team
  // agent keeps the pre-9 rule, judged on its real final reply (this event
  // never carries a launch acknowledgement): a non-empty reply.
  const replied = typeof input.text === 'string' && input.text.trim().length > 0;
  let credited = holding.length === 0 && worked && (owned ? receipt.complete : replied);
  let reason: AgentRunRow['reason'] = worked ? undefined : 'no-work';

  // The claims (#receipt-claims): what the `done` lines can be held to. Judged
  // once, on the receipt that is taken (a complete one). A failed claim
  // withholds the credit: the work is not what the receipt says.
  const brief = start ? startItemsOf(root, input.sessionId, run, opts) : null;
  const role = briefRoleOf(input.agentType);
  let judged: ReturnType<typeof checkClaims> | null = null;
  // A receipt that says the brief was wrong is not checked against that brief: the claims are judged with none.
  const briefWrong = [...receipt.blockers, ...receipt.flags].some((b) => b.code === 'brief-wrong');
  // With the brief rejected, a `done` claim that needs the brief (an item the brief did not print, or a line with no file) cannot be judged:
  // the receipt is not credited on it. Trap items are always unjudged, so they do not count.
  let unjudged = false;
  if (receipt.complete) {
    try {
      let covers: ((file: string) => readonly string[] | undefined) | undefined;
      if (receipt.items.some((i) => i.status === 'done' && /^o\d+$/.test(i.id))) {
        const map = loadWorkMap({ rootDir: root, aggregation: { symbols: [], purposeFiles: [] } }, { build: false });
        if (map) covers = (f) => map.checks.byFile[f]?.covers;
      }
      judged = checkClaims({
        rootDir: root, sessionId: input.sessionId, agentId: input.agentId,
        tags: role !== null && TAGGING_ROLES.includes(role),
        transcriptPath: input.transcriptPath, ...(input.cwd ? { cwd: input.cwd } : {}), brief: briefWrong ? null : brief, ...(covers ? { mapCovers: covers } : {}),
        items: receipt.items.map((i) => ({ id: i.id, status: i.status, evidence: receipt.evidence[i.id]?.text ?? '', ...(receipt.evidence[i.id]?.cut ? { evidenceCut: true as const } : {}), ...(i.answer ? { answer: i.answer } : {}) })),
      });
    } catch (err) {
      log.component('#receipt-claims').warn('The claims could not be checked', { error: (err as Error).message });
    }
  }
  const failures = owned ? judged?.failures ?? [] : [];
  if (credited && failures.length > 0) {
    credited = false;
    reason = 'claim-failed';
  }
  const trapsDone = receipt.items.filter((i) => i.status === 'done' && /^t\d+$/.test(i.id)).length;
  if (briefWrong && (judged?.claims.unverifiable ?? 0) > trapsDone) {
    unjudged = true;
    credited = false;
    // a withholding blocker keeps its own reason (the state line says `blocker`); only an otherwise unheld receipt says brief-wrong
    if (reason === undefined && holding.length === 0) reason = 'brief-wrong';
  }
  // While the session has an unresolved blocker from a Paradigm agent, only a
  // worked, receipted return credits (and so writes the orchestration marker).
  let open = readOpenBlockers(root, input.sessionId, opts);
  if (credited && open.length > 0 && !receipt.complete) {
    credited = false;
    reason = 'open-blocker';
  }

  const row: AgentRunRow = {
    timestamp,
    run,
    ...(input.sessionId ? { session: input.sessionId } : {}),
    ...(input.agentId ? { agent_id: input.agentId } : {}),
    agent_type: agent,
    ...(input.model ? { model: input.model } : {}),
    tier,
    event: input.event,
    attempt: alreadyAsked ? 2 : 1,
    asked: ask,
    receipt: {
      state,
      present: receipt.present,
      parsed: receipt.complete,
      unparsed: receipt.unparsed,
      ended: receipt.ended,
      ...(receipt.run ? { claimed_run: receipt.run } : {}),
      ...(runMismatch ? { run_mismatch: true } : {}),
      ...(receipt.order ? { order: receipt.order } : {}),
      items: { done: count('done'), na: count('na'), notdone: count('notdone'), unreported: count('unreported') },
      ...(judged && Object.keys(judged.kinds).length > 0 ? { by_kind: judged.kinds } : {}),
      notes: receipt.notes.length,
      ...(receipt.loose > 0 ? { loose: receipt.loose } : {}),
    },
    claims: judged?.claims ?? { checked: 0, held: 0, located: 0, failed: 0, unverifiable: count('done') },
    ...(failures.length > 0 ? { claims_failed: failures } : {}),
    blockers: receipt.blockers.filter((b) => withholds(b)).length,
    flags: receipt.flags.length,
    ...(wayUp ? { way_up: { target: wayUp.target } } : {}),
    owned,
    ...(tools !== null ? { tools } : {}),
    ...(reason ? { reason } : {}),
    ...(input.agentId ? { brief: readRunBrief(root, input.sessionId, input.agentId, start ? { run, ...start } : null) } : {}),
  };

  // The record of use (#note-use). Every note the hooks handed to this run
  // gets a row: what the receipt said, or `unreported`. Written once per run,
  // at its final return: with a parsed receipt, or when no further return is
  // expected (this one is not being asked again). The run's delivery log is
  // marked `ingested` so a second stop event adds nothing.
  const noteLog = input.agentId ? readRunLog(root, input.sessionId, input.agentId, opts) : { delivered: [], ingested: true };
  if (!noteLog.ingested && (receipt.complete || !ask) && (noteLog.delivered.length > 0 || receipt.notes.length > 0)) {
    // A note's reason describes a person's note: it never lands in a repo home.
    const noteHome = effectiveHome(homeOf('note-use', null, readLearningHomeConfig(root)), root, opts);
    const noteRows = noteUseRows(noteLog.delivered, receipt.parsed ? receipt.notes : [], { timestamp, run, agent }, noteHome !== 'repo');
    tryAppend('note-use', root, noteRows, opts);
    if (noteLog.delivered.length > 0) {
      const of = (r: NoteStatus): number => noteRows.filter((n) => n.delivered !== false && n.result === r).length;
      row.notes = { delivered: noteLog.delivered.map((d) => d.id), applied: of('applied'), na: of('na'), unreported: of('unreported') };
      try {
        appendStateFile(noteRunLog(root, input.sessionId, input.agentId, opts), 'ingested\n', { root: rootDir });
      } catch (err) {
        log.component('#receipt-ingest').warn('Could not mark the note delivery log as ingested', { error: (err as Error).message });
      }
    }
  }

  const pending: string[] = [];
  // Flags and blockers are written once per run: with the receipt that is taken, or when no further return is expected.
  if (receipt.complete || (receipt.parsed && !ask)) {
    const flagRow = (f: ReceiptFlag, severity: FlagRow['severity']): FlagRow => ({
      timestamp, run, agent_type: agent, code: f.code, target: f.target, text: f.text, severity, ...(f.written ? { written_code: f.written } : {}),
    });
    const flagRows: FlagRow[] = [...receipt.blockers.map((b) => flagRow(b, 'blocker')), ...receipt.flags.map((f) => flagRow(f, 'drawback'))];
    // A failed claim goes to the relay under a code only Paradigm raises: fixed words, the item id and a file basename.
    // Said once per line when the Stop hook will not hold the turn for it (level none or minimal, or the check turned down).
    const hold = failures.length > 0 ? claimsStopHold(root) : null;
    for (const f of failures) {
      flagRows.push({ timestamp, run, agent_type: agent, code: 'claim-failed', target: f.target !== '-' ? f.target : f.item, text: `item ${f.item} ${CLAIM_FAIL_TEXT[f.code]}`, severity: 'drawback', source: 'ingest' });
      pending.push(claimFailedLine(agent, run, f, hold && !hold.holds ? hold.clause : ''));
    }
    // A trap answered `conflicts`: the agent says the code contradicts what the ledger says there.
    // Raised as `ledger-wrong` on the component that owns the trap (review M1); fixed words only.
    for (const i of receipt.items) {
      if (i.answer !== 'conflicts') continue;
      const owner = brief?.items.find((b) => b.id === i.id && b.kind === 'trap')?.owner;
      flagRows.push({ timestamp, run, agent_type: agent, code: 'ledger-wrong', target: owner ?? i.id, text: `trap item ${i.id} answered conflicts`, severity: 'drawback', source: 'ingest' });
    }
    tryAppend('flags', root, flagRows, opts);
    for (const b of receipt.blockers) {
      if (b.code === 'needs-tier') {
        const up = nextTier(tier);
        pending.push(`${agent} (${tier}) asked to go up on ${b.target}. ${up ? `Re-run with model: ${up}.` : 'Re-run on a higher tier.'}`);
      } else if (!withholds(b)) {
        // NOT CREDITED (below) already says that an unjudged receipt rejected its brief.
        if (!(unjudged && b.code === 'brief-wrong')) pending.push(creditKeepingLine(agent, run, b, credited === true));
      } else {
        pending.push(`BLOCKER from ${agent} (${run}): ${b.code} ${b.target}. The work is not done; its report has the detail.`);
      }
    }
    for (const f of receipt.flags) {
      if (!withholds(f) && !(unjudged && f.code === 'brief-wrong')) pending.push(creditKeepingLine(agent, run, f, credited === true));
    }
    if (unjudged) pending.push(`NOT CREDITED: ${agent} (${run}) rejected its brief, and a claim could not be judged without it. Its claims are unverifiable.`);
    if (runMismatch) pending.push(`RUN MISMATCH: ${agent} (${run}) returned a receipt for ${receipt.run}, not the run it was handed (${bound}). Check which run it answered.`);
    if (owned && holding.length > 0) {
      open = [...open, ...holding.map((b) => `${agent} ${run} ${b.code} ${b.target}`)].slice(-50);
      writeOpenBlockers(root, input.sessionId, open, opts);
    } else if (credited && open.length > 0 && !briefWrong) {
      // A later worked, clean receipt from the same agent type clears a blocker of the same work (sameWork). A blocker whose run
      // has no known files clears too: nothing else can release it (9.0.1). A blocker whose run has known files, none shared, stays.
      // A wrong-agent or cannot-observe blocker is resolved by another agent type: any owned type clears it on a shared file.
      // A run that rejected its brief clears nothing (the files come from that brief).
      const now = workFrom(run, input.agentId || null);
      // A cross-type clear needs work done: a receipt of only na or trap items clears nothing across types. A read-only role
      // (its shipped definition says writes: none) may clear only cannot-observe, never wrong-agent.
      const doneWork = receipt.items.some((i) => i.status === 'done' && !/^t\d+$/.test(i.id));
      const readOnlyNow = roleDefinitionFor(agent.replace(/^paradigm:/, ''))?.writes === 'none';
      const left = open.filter((l) => {
        const [type, runL, code] = l.split(' ');
        const shared = code === 'wrong-agent' || code === 'cannot-observe';
        if (type !== agent) {
          if (!(shared && owned) || !doneWork) return true;
          if (readOnlyNow && code !== 'cannot-observe') return true;
          const other = workOfRun(runL);
          return ![...other.files].some((f) => now.files.has(f));
        }
        const older = workOfRun(runL);
        if (sameWork(now, older)) return false;
        return older.files.size > 0;
      });
      if (left.length !== open.length) writeOpenBlockers(root, input.sessionId, left, opts);
    }
  }
  try {
    if (failures.length > 0) recordFailedClaims(root, input.sessionId, run, agent, failures, opts);
    else if (credited && receipt.complete && owned && !briefWrong) {
      resolveFailedClaims(root, input.sessionId, agent, workFrom(run, input.agentId || null), workOfRun, opts);
    }
  } catch (err) {
    log.component('#receipt-claims').warn('Could not write the failed claims of the session', { error: (err as Error).message });
  }
  if (credited) creditDelegation(root, input, run, timestamp, opts);
  // The final stop of the run: this return is not being asked again. A handback is followed by a stop, which clears it.
  if (input.event === 'subagent-stop' && !ask && clearAsync() && credited) {
    creditBackground(receipt.parsed ? 'parsed' : 'none');
  }
  // A missing receipt is a gap only for an agent that was given the form and whose run did something.
  if (!receipt.complete && !ask && owned && worked) {
    pending.push(
      receipt.parsed
        ? `${agent} (${run}) returned a receipt with no item status${alreadyAsked ? ' after being asked once' : ''}. Its claims are unchecked.`
        : `${agent} (${run}) returned no receipt${alreadyAsked ? ' after being asked once' : ''}. Its claims are unchecked.`,
    );
  }

  // The ask prints the run's own form when a start brief recorded one: the
  // one this receipt names, else the one bound to THIS agent id when it
  // started. An agent with neither gets the plain ask, with no run id: never
  // the form of another agent of its type.
  let askForm: readonly string[] | undefined;
  if (ask) {
    const askRun = start ? run : null;
    const items = askRun ? startItemsOf(root, input.sessionId, askRun, opts) : null;
    if (askRun && items && items.items.length > 0) askForm = receiptFormLines(items.items.map((i) => i.id), askRun);
  }

  row.ingest_ms = Date.now() - started;
  tryAppend('agent-runs', root, [row], opts);
  writeState(file, state, run, ask || alreadyAsked ? 1 : 0, credited, reason ?? (holding.length > 0 ? 'blocker' : '-'));
  const queued = queuePending(root, input.sessionId, pending, opts);
  sweepSessionState(root, opts);
  try {
    refreshRelayStatus(root, opts);
  } catch (err) {
    log.component('#relay').warn('Could not refresh the relay status', { error: (err as Error).message });
  }

  return {
    state,
    run,
    asked: ask,
    output: ask ? JSON.stringify({ decision: 'block', reason: receiptAskText(receipt.present ? 'incomplete' : 'none', askForm) }) : null,
    pending: queued,
    credited,
    ...(reason ? { reason } : {}),
    ...(judged ? { claims: judged.claims } : {}),
    skipped: false,
  };
}
