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
 *           (a `paradigm:*` agent) its receipt parsed;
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
  type PathForOptions,
} from './learning-stores.js';
import { log } from './mcp-logger.js';
import { refreshRelayStatus } from './relay.js';
import { readBriefIndexHeader, type BriefIndexState } from './brief-index.js';
import { startBriefOf } from './brief-start.js';
import { noteRunLog, readRunLog } from './note-index.js';
import { noteUseRows } from './note-use.js';

export const RECEIPT_CODES = [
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
export type ReceiptCode = (typeof RECEIPT_CODES)[number];

/** Free text of one receipt line, after stripping. */
export const RECEIPT_TEXT_MAX = 120;
/**
 * A target is the one piece of agent-written text that is shown again (the
 * relay's key). It is a token: no space, a small alphabet, and short, so it
 * names a tool, a symbol or a file and has little room for a sentence.
 */
const TARGET_MAX = 40;
/** Only the tail of a reply is read: the last block wins, and a reply has no upper size. */
const REPLY_TAIL_CHARS = 200_000;
/** Lines of one block that are read; the rest are counted as unparsed. */
const BLOCK_LINES_MAX = 400;

/** Characters a reader cannot see and a model can (the set #ledger-slice-command strips). */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu;

export type ItemStatus = 'done' | 'na' | 'notdone' | 'unreported';
export type NoteStatus = 'applied' | 'na' | 'unreported';

export interface ReceiptItem { id: string; status: ItemStatus; text: string }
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
  /** The run id on the header, or null for `--`. As the agent wrote it: not trusted as a join key. */
  run: string | null;
  /** The block was closed with END. */
  ended: boolean;
  items: ReceiptItem[];
  notes: ReceiptNote[];
  blockers: ReceiptFlag[];
  flags: ReceiptFlag[];
  /** Non-empty lines of the block that matched nothing. */
  unparsed: number;
  /** Blocker and flag lines that were read from outside the block (above the header, after END, or with no block). */
  loose: number;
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

/** File name endings a target may carry. A closed list: `stock.remove` is a method, not a file. */
const FILE_EXT = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'jsonl', 'yaml', 'yml', 'md', 'mdx', 'sh', 'bash', 'zsh', 'ps1', 'py', 'rb', 'go', 'rs',
  'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte',
  'sql', 'toml', 'ini', 'cfg', 'conf', 'env', 'lock', 'txt', 'xml', 'svg', 'png', 'jpg', 'gif', 'csv', 'diff', 'patch', 'log', 'purpose',
  'agent', 'db', 'proto', 'graphql', 'gradle', 'tf', 'dart', 'lua', 'ex', 'exs', 'scala', 'pen',
]);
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

const HEADER = /^receipt\b\s*:?\s*(\S+)?\s*:?$/i;
const RUN_TOKEN = /^[a-z]{1,3}-[a-z0-9-]{2,24}$/i;

function headerRun(line: string): { run: string | null } | null {
  // The header copied as a form prints it: `RECEIPT <run id or -->`.
  if (/^receipt\s*:?\s*<[^<]{0,40}>$/i.test(line)) return { run: null };
  const m = HEADER.exec(line);
  if (!m) return null;
  const tok = m[1];
  if (tok === undefined || /^-{1,2}$/.test(tok)) return { run: null };
  const bare = tok.replace(/^[<([]+|[>)\]:.,]+$/g, '');
  // Any other word after RECEIPT is prose ("Receipt below."), not a header.
  return RUN_TOKEN.test(bare) ? { run: bare.toLowerCase() } : null;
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
function relayLineOf(line: string, anywhere: boolean): ReceiptFlag | 'template' | 'nothing' | null {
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
  const target = targetOf(tokens[2]);
  // `none`, `n/a`, `-` in the target's place is no target and not part of the reason.
  // (a lone `-` there was dropped as a separator: `flag slow -` is read from the line as written)
  const nothing = NOTHING.test((tokens[2] ?? '').replace(/[.;:,]+$/, '')) || (raw.length === 3 && NOTHING.test(raw[2]));
  // Not a target: the token is the first word of the reason and stays in the text.
  const text = target !== null || nothing ? restText(tokens, 3) : restText(tokens, 2);
  // `flag tool-missing none`: nothing to report. `flag other none` is kept: `other` has no meaning without its line.
  if (nothing && text === '' && code !== 'other') return 'nothing';
  const written = known ? '' : cleanToken(rawCode, /[a-z0-9_-]/, TARGET_MAX);
  return { code, target: target ?? '-', text, ...(written ? { written } : {}) };
}

/**
 * Parse the last RECEIPT block of `text`, and the blocker and flag lines
 * written anywhere else in it. Never throws.
 */
export function parseReceipt(text: unknown): ParsedReceipt {
  const out: ParsedReceipt = { present: false, parsed: false, run: null, ended: false, items: [], notes: [], blockers: [], flags: [], unparsed: 0, loose: 0 };
  if (typeof text !== 'string' || text.length === 0) return out;
  const rawLines = text.slice(-REPLY_TAIL_CHARS).split(/\r?\n/);
  const lines = rawLines.map(normaliseLine);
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
    const tokens = fieldTokens(line.split(/\s+/));
    const kind = strip(tokens[0]).toLowerCase();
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
      const unfilled = after.trim() === '' || TEMPLATE.test(after);
      if (kind === 'item') {
        if (unfilled) items.set(id.toLowerCase(), { id: id.toLowerCase(), status: 'unreported', text: '' });
        else if (status === 'done' || status === 'na' || status === 'notdone') items.set(id.toLowerCase(), { id: id.toLowerCase(), status, text: restText(tokens, from) });
        else out.unparsed++;
      } else {
        if (unfilled) notes.set(id, { id, status: 'unreported', text: '' });
        else if (status === 'applied' || status === 'na') notes.set(id, { id, status, text: restText(tokens, from) });
        else out.unparsed++;
      }
      continue;
    }
    if (kind === 'blocker' || kind === 'flag') {
      const entry = relayLineOf(line, false);
      // The form prints both optional lines: one left as printed, or filled in with "none", is not a line that failed to parse.
      if (entry === null) out.unparsed++;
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
    if (entry && typeof entry === 'object' && add(kind, entry)) out.loose++;
  }

  out.items = [...items.values()];
  out.notes = [...notes.values()];
  out.parsed =
    out.blockers.length > 0 ||
    out.flags.length > 0 ||
    out.items.some((i) => i.status !== 'unreported') ||
    out.notes.some((n) => n.status !== 'unreported');
  return out;
}

// ── The form and the one question ──

/**
 * What each code means, in a few words. Printed in every form (the five
 * definitions in plugins/paradigm/agents and the ask below): without them
 * agents invented codes, and one complaint was stored under four keys.
 */
export const RECEIPT_CODE_MEANINGS: Record<ReceiptCode, string> = {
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
export const RECEIPT_CODE_LINES: string[] = RECEIPT_CODES.map((c) => ` ${c.padEnd(17)} ${RECEIPT_CODE_MEANINGS[c]}`);

/**
 * The two optional lines of every form. They are printed INSIDE the block,
 * above END, to be deleted or filled in: printed under END (8.x phase 1) they
 * drew the agent's own lines there, outside the block.
 */
export const RECEIPT_FORM_OPTIONAL = ['blocker <code> <target> <why>', 'flag <code> <target> <what>'];

/** What a form says about a target. */
export const RECEIPT_TARGET_RULE = '<target> is ONE token: a file path, a tool name or a #symbol.';

/**
 * What a subagent is told, once, when its reply had no receipt. A block at
 * SubagentStop replaces the report the coordinator receives with whatever the
 * agent says next, so the text asks for the whole report again. Fixed words
 * only: nothing the agent wrote is in it. The form is the last thing in it:
 * nothing instructive follows END.
 */
export const RECEIPT_ASK_TEXT = [
  'Paradigm: your reply had no receipt, so it has not been handed over yet. You are asked once.',
  'Send your full report again, complete (the coordinator will see only your next reply), and end it with the RECEIPT form from your instructions, filled in.',
  'If your instructions have no form, use the one below: one line per thing you were asked to do, status done | na | notdone, then the evidence or the reason.',
  'The blocker and flag lines are optional: delete each one you do not need, or fill it in and keep it above END. A blocker line is the right answer when you could not do the work.',
  `${RECEIPT_TARGET_RULE} <code> is one of:`,
  ...RECEIPT_CODE_LINES,
  'RECEIPT --',
  'item c1 <done | na | notdone> <evidence or reason>',
  ...RECEIPT_FORM_OPTIONAL,
  'END',
].join('\n');

// ── Ingest ──

export type ReceiptEvent = 'subagent-stop' | 'handback' | 'post-agent';
export type ReceiptState = 'parsed' | 'unparsed' | 'none' | 'unread';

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
}

/** Tool calls are counted up to here: the rule only asks "none, or some". */
const TOOL_COUNT_MAX = 50;
/** Bytes of a transcript read for the count. A run with no tool call has a transcript of a few KB. */
const TRANSCRIPT_READ_MAX = 8 * 1024 * 1024;
const TOOL_USE = /"type":"tool_use","id":"[^"]{1,80}","name":"([^"]{1,120})"/g;

/**
 * How many tool calls an agent run made, from its transcript: the
 * `{"type":"tool_use",…,"name":…}` records, the hand-back call left out (in
 * auto mode every run ends with one). Only that record shape is looked for,
 * never the reply: what an agent wrote is a JSON string, where a quote is
 * written `\"`, so its text cannot add a record.
 * Returns null when the file cannot be read or is not a `.jsonl`: unknown is
 * never taken for "none".
 */
export function countAgentToolCalls(file: string | undefined | null): number | null {
  if (!file || !path.isAbsolute(file) || !file.endsWith('.jsonl')) return null;
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    let count = 0;
    let carry = '';
    let total = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      total += n;
      const chunk = carry + buf.toString('latin1', 0, n);
      TOOL_USE.lastIndex = 0;
      let last = 0;
      for (let m = TOOL_USE.exec(chunk); m; m = TOOL_USE.exec(chunk)) {
        if (m[1] !== 'SubagentHandback') count++;
        last = TOOL_USE.lastIndex;
      }
      if (count >= TOOL_COUNT_MAX || total >= TRANSCRIPT_READ_MAX) break;
      // a record cut by the chunk edge is matched with the next chunk
      carry = chunk.slice(Math.max(last, chunk.length - 400));
    }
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
    return { ...base, agentId, agentType: typeOf(p.agent_type), model: modelOf(p.model), text: typeof message === 'string' ? message : null, ...(transcript ? { transcriptPath: transcript } : {}) };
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
    items: { done: number; na: number; notdone: number; unreported: number };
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
  reason?: 'no-work' | 'open-blocker';
  /** Phase 1 judges no claim: every `done` item is unchecked. */
  claims: { checked: number; failed: number; unchecked: number };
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
    const file = path.join(sessionsDir(path.resolve(rootDir)), `${sessionId || 'nosid'}.${agentId}.briefs`);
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
export interface FlagRow {
  timestamp: string;
  run: string;
  agent_type: string;
  code: ReceiptCode;
  target: string;
  text: string;
  severity: 'blocker' | 'drawback';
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
  /** Why not, when the reason is one of the two rules of AgentRunRow.reason. */
  reason?: 'no-work' | 'open-blocker';
  /** Nothing was written: an earlier event already ingested this run, or the event carried no receipt and is not the place to ask. */
  skipped: boolean;
}

export interface IngestOptions extends PathForOptions {
  now?: Date;
  /** False: never ask (PARADIGM_RECEIPT_ASK=off). A missing receipt is recorded and left. */
  ask?: boolean;
}

const sessionsDir = (root: string): string => path.join(root, '.paradigm', '.sessions');

/** `<state> <run> <asked> <credit|hold> <why>` on one line, so a shell hook reads it with `read` (_pm_receipt_state). `<why>` is `no-work`, `open-blocker`, `blocker` or `-`. */
function stateFile(root: string, input: IngestInput): string | null {
  if (!input.agentId) return null;
  return path.join(sessionsDir(root), `${input.sessionId || 'nosid'}.${input.agentId}.receipt`);
}

export function readReceiptState(file: string | null): { state: ReceiptState; run: string; asked: number; credited: boolean } | null {
  if (!file) return null;
  try {
    const [state, run, asked, credit] = fs.readFileSync(file, 'utf8').trim().split(/\s+/);
    if (state !== 'parsed' && state !== 'unparsed' && state !== 'none' && state !== 'unread') return null;
    return { state, run: /^r-[0-9a-f]{8}$/.test(run ?? '') ? run : '', asked: asked === '1' ? 1 : 0, credited: credit === 'credit' };
  } catch {
    return null;
  }
}

function writeState(file: string | null, state: ReceiptState, run: string, asked: number, credited: boolean, why: string): void {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${state} ${run} ${asked} ${credited ? 'credit' : 'hold'} ${why}\n`, 'utf8');
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not write the receipt state file', { error: (err as Error).message });
  }
}

/** A line for the coordinator may hold these characters only; the shell hook checks the same set before printing. */
export const PENDING_LINE = /^[A-Za-z0-9 .,:;()#$^!~_/@=+-]{1,240}$/;

function queuePending(root: string, sessionId: string, lines: string[]): string[] {
  const safe = lines.filter((l) => PENDING_LINE.test(l));
  if (safe.length === 0 || !sessionId) return safe;
  try {
    fs.mkdirSync(sessionsDir(root), { recursive: true });
    fs.appendFileSync(path.join(sessionsDir(root), `${sessionId}.pending`), safe.join('\n') + '\n', 'utf8');
  } catch (err) {
    log.component('#receipt-ingest').warn('Could not queue lines for the coordinator', { error: (err as Error).message });
  }
  return safe;
}

/** The orchestration gate's credit: a parsed receipt from a team agent (the payload shape of #orchestration-marker). */
function creditDelegation(root: string, input: IngestInput, run: string, timestamp: string): void {
  try {
    const payload = { timestamp, type: 'orchestrated', verdicts: 1, source: 'delegation', subagent: input.agentType, receipt: run, ...(input.sessionId ? { session: input.sessionId } : {}) };
    const file = input.sessionId ? path.join(sessionsDir(root), `${input.sessionId}.orchestrated`) : path.join(root, '.paradigm', '.orchestrated');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(payload) + '\n', 'utf8');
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
const blockersFile = (root: string, sessionId: string): string => path.join(sessionsDir(root), `${sessionId || 'nosid'}.blockers`);

function readOpenBlockers(root: string, sessionId: string): string[] {
  try {
    return fs.readFileSync(blockersFile(root, sessionId), 'utf8').split('\n').filter((l) => /^[A-Za-z0-9:._-]+ r-[0-9a-z-]+ [a-z-]+ \S+$/.test(l));
  } catch {
    return [];
  }
}

function writeOpenBlockers(root: string, sessionId: string, lines: string[]): void {
  const file = blockersFile(root, sessionId);
  try {
    if (lines.length === 0) fs.rmSync(file, { force: true });
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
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
  const file = stateFile(root, input);
  const prev = readReceiptState(file);
  const receipt = parseReceipt(input.text);
  // A start brief hands an agent its run id; a receipt that names one this
  // session handed to this agent type keeps it, so the brief and the receipt
  // are one run. Any other claimed id stays `claimed_run` only.
  const start = receipt.run ? startBriefOf(root, input.sessionId, receipt.run, input.agentType) : null;
  const run = (start && receipt.run) || prev?.run || `r-${randomBytes(4).toString('hex')}`;
  const skip = (state: ReceiptState): IngestResult => ({ state, run, asked: false, output: null, pending: [], credited: prev?.credited ?? false, skipped: true });

  // One run, one parsed receipt: a later event of the same run adds nothing.
  if (prev?.state === 'parsed') return skip('parsed');
  // A fallback event after the host already delivered this run's stop.
  if (input.event === 'post-agent' && prev) return skip(prev.state);

  // The hand-back call is read, never judged: with no receipt in it, SubagentStop decides.
  if (input.event === 'handback' && !receipt.parsed) return skip(prev?.state ?? 'none');

  const state: ReceiptState = receipt.parsed ? 'parsed' : receipt.present ? 'unparsed' : 'none';
  const alreadyAsked = (prev?.asked ?? 0) >= 1 || input.stopHookActive;
  const owned = isParadigmOwnedAgent(input.agentType);
  // Did the run DO something: at least one tool call. Unknown (no count on the
  // event and no transcript to read) is taken as yes, the rule before 9.0.
  const tools = typeof input.toolCalls === 'number' ? input.toolCalls : countAgentToolCalls(input.transcriptPath);
  const worked = tools === null || tools > 0;
  // The ask: a Paradigm agent whose run did something and sent no receipt. A
  // question answered from context is not asked (15 of 15 such returns were, in
  // the phase 1 measurement, at about 15,000 input-side tokens each).
  const ask = owned && worked && !receipt.parsed && input.event === 'subagent-stop' && !alreadyAsked && opts.ask !== false;
  const tier = tierOf(input.model);
  const agent = input.agentType || 'agent';
  const count = (s: ItemStatus): number => receipt.items.filter((i) => i.status === s).length;
  const wayUp = receipt.blockers.find((b) => b.code === 'needs-tier');

  // The credit is per delegation and needs work. A blocker withholds it: the
  // work is not done. An owned agent needs a parsed receipt. Any other team
  // agent keeps the pre-9 rule, judged on its real final reply (this event
  // never carries a launch acknowledgement): a non-empty reply.
  const replied = typeof input.text === 'string' && input.text.trim().length > 0;
  let credited = receipt.blockers.length === 0 && worked && (owned ? receipt.parsed : replied);
  let reason: AgentRunRow['reason'] = worked ? undefined : 'no-work';
  // While the session has an unresolved blocker from a Paradigm agent, only a
  // worked, receipted return credits (and so writes the orchestration marker).
  let open = readOpenBlockers(root, input.sessionId);
  if (credited && open.length > 0 && !receipt.parsed) {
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
      parsed: receipt.parsed,
      unparsed: receipt.unparsed,
      ended: receipt.ended,
      ...(receipt.run ? { claimed_run: receipt.run } : {}),
      items: { done: count('done'), na: count('na'), notdone: count('notdone'), unreported: count('unreported') },
      notes: receipt.notes.length,
      ...(receipt.loose > 0 ? { loose: receipt.loose } : {}),
    },
    claims: { checked: 0, failed: 0, unchecked: count('done') },
    blockers: receipt.blockers.length,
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
  if (!noteLog.ingested && (receipt.parsed || !ask) && (noteLog.delivered.length > 0 || receipt.notes.length > 0)) {
    // A note's reason describes a person's note: it never lands in a repo home.
    const noteHome = effectiveHome(homeOf('note-use', null, readLearningHomeConfig(root)), root, opts);
    const noteRows = noteUseRows(noteLog.delivered, receipt.parsed ? receipt.notes : [], { timestamp, run, agent }, noteHome !== 'repo');
    tryAppend('note-use', root, noteRows, opts);
    if (noteLog.delivered.length > 0) {
      const of = (r: NoteStatus): number => noteRows.filter((n) => n.delivered !== false && n.result === r).length;
      row.notes = { delivered: noteLog.delivered.map((d) => d.id), applied: of('applied'), na: of('na'), unreported: of('unreported') };
      try {
        fs.appendFileSync(noteRunLog(root, input.sessionId, input.agentId, opts), 'ingested\n', 'utf8');
      } catch (err) {
        log.component('#receipt-ingest').warn('Could not mark the note delivery log as ingested', { error: (err as Error).message });
      }
    }
  }

  const pending: string[] = [];
  if (receipt.parsed) {
    const flagRow = (f: ReceiptFlag, severity: FlagRow['severity']): FlagRow => ({
      timestamp, run, agent_type: agent, code: f.code, target: f.target, text: f.text, severity, ...(f.written ? { written_code: f.written } : {}),
    });
    const flagRows: FlagRow[] = [...receipt.blockers.map((b) => flagRow(b, 'blocker')), ...receipt.flags.map((f) => flagRow(f, 'drawback'))];
    tryAppend('flags', root, flagRows, opts);
    for (const b of receipt.blockers) {
      if (b.code === 'needs-tier') {
        const up = nextTier(tier);
        pending.push(`${agent} (${tier}) asked to go up on ${b.target}. ${up ? `Re-run with model: ${up}.` : 'Re-run on a higher tier.'}`);
      } else {
        pending.push(`BLOCKER from ${agent} (${run}): ${b.code} ${b.target}. The work is not done; its report has the detail.`);
      }
    }
    if (owned && receipt.blockers.length > 0) {
      open = [...open, ...receipt.blockers.map((b) => `${agent} ${run} ${b.code} ${b.target}`)].slice(-50);
      writeOpenBlockers(root, input.sessionId, open);
    } else if (credited && open.length > 0) {
      // A later worked, clean receipt from the same agent type is that work done: its blockers are resolved.
      const left = open.filter((l) => l.split(' ')[0] !== agent);
      if (left.length !== open.length) writeOpenBlockers(root, input.sessionId, left);
    }
  }
  if (credited) {
    creditDelegation(root, input, run, timestamp);
    {
      // A background agent: PostToolUse(Agent) ran at launch and will not run again, so the credited funnel row is written here.
      const asyncMark = input.agentId ? path.join(sessionsDir(root), `${input.sessionId || 'nosid'}.${input.agentId}.async`) : '';
      if (asyncMark && fs.existsSync(asyncMark)) {
        tryAppend('team-funnel', root, [{ timestamp, type: 'delegation', source: 'receipt-ingest', subagent: agent, credited: true, receipt: receipt.parsed ? 'parsed' : 'none', ...(input.sessionId ? { session: input.sessionId } : {}) }], opts);
        try { fs.rmSync(asyncMark, { force: true }); } catch { /* swept with the session files */ }
      }
    }
  }
  // A missing receipt is a gap only for an agent that was given the form and whose run did something.
  if (!receipt.parsed && !ask && owned && worked) {
    pending.push(`${agent} (${run}) returned no receipt${alreadyAsked ? ' after being asked once' : ''}. Its claims are unchecked.`);
  }

  row.ingest_ms = Date.now() - started;
  tryAppend('agent-runs', root, [row], opts);
  writeState(file, state, run, ask || alreadyAsked ? 1 : 0, credited, reason ?? (receipt.blockers.length > 0 ? 'blocker' : '-'));
  const queued = queuePending(root, input.sessionId, pending);
  try {
    refreshRelayStatus(root, opts);
  } catch (err) {
    log.component('#relay').warn('Could not refresh the relay status', { error: (err as Error).message });
  }

  return {
    state,
    run,
    asked: ask,
    output: ask ? JSON.stringify({ decision: 'block', reason: RECEIPT_ASK_TEXT }) : null,
    pending: queued,
    credited,
    ...(reason ? { reason } : {}),
    skipped: false,
  };
}
