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
 * is stored as `other`.
 *
 * parseReceipt is tolerant: case-insensitive, bullets, backticks, bold and
 * headings are accepted, the LAST block in the text wins, a missing END is
 * survived, and lines of the block that do not parse are counted.
 *
 * ingestReceipt is the one writer. It is called by `paradigm internal
 * receipt-ingest` from the SubagentStop hook (last_assistant_message), the
 * PreToolUse hook on SubagentHandback (tool_input.message) and, where the
 * host delivered neither, the PostToolUse hook on Agent (tool_response). It
 * never reads a transcript file.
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
export interface ReceiptFlag { code: ReceiptCode; target: string; text: string }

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

/** Parse the last RECEIPT block of `text`. Never throws. */
export function parseReceipt(text: unknown): ParsedReceipt {
  const out: ParsedReceipt = { present: false, parsed: false, run: null, ended: false, items: [], notes: [], blockers: [], flags: [], unparsed: 0 };
  if (typeof text !== 'string' || text.length === 0) return out;
  const lines = text.slice(-REPLY_TAIL_CHARS).split(/\r?\n/).map(normaliseLine);
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const h = headerRun(lines[i]);
    if (h) {
      start = i;
      out.run = h.run;
      break;
    }
  }
  if (start < 0) return out;
  out.present = true;

  const items = new Map<string, ReceiptItem>();
  const notes = new Map<string, ReceiptNote>();
  let read = 0;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '' || /^[~]{3,}|^-{3,}$|^={3,}$/.test(line)) continue;
    if (/^end\.?$/i.test(line)) {
      out.ended = true;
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
      const rawCode = strip(tokens[1]).toLowerCase();
      if (!rawCode || TEMPLATE.test(tokens.slice(1).join(' '))) {
        out.unparsed++;
        continue;
      }
      const code = (RECEIPT_CODES as readonly string[]).includes(rawCode) ? (rawCode as ReceiptCode) : 'other';
      const entry: ReceiptFlag = { code, target: cleanTarget(tokens[2]), text: restText(tokens, 3) };
      (kind === 'blocker' ? out.blockers : out.flags).push(entry);
      continue;
    }
    out.unparsed++;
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

/** The two help lines printed under every form. */
export const RECEIPT_FORM_HELP = [
  'Add lines only if needed:  blocker <code> <target> <text>   flag <code> <target> <text>',
  `Codes: ${RECEIPT_CODES.join(' ')}`,
];

/**
 * What a subagent is told, once, when its reply had no receipt. A block at
 * SubagentStop replaces the report the coordinator receives with whatever the
 * agent says next, so the text asks for the whole report again. Fixed words
 * only: nothing the agent wrote is in it.
 */
export const RECEIPT_ASK_TEXT = [
  'Paradigm: your reply had no receipt, so it has not been handed over yet.',
  'Send your full report again, complete (the coordinator will see only your next reply), and end it with the RECEIPT form from your instructions, filled in.',
  'If your instructions have no form, use this one: one line per thing you were asked to do, status done | na | notdone, then the evidence or the reason.',
  'RECEIPT --',
  'item c1 <done | na | notdone> <evidence or reason>',
  'END',
  ...RECEIPT_FORM_HELP,
  'You are asked once. A blocker line is the right answer when you could not do the work.',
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
  if (ev === 'subagent-stop') {
    return { ...base, agentId: idOf(p.agent_id), agentType: typeOf(p.agent_type), model: modelOf(p.model), text: typeof p.last_assistant_message === 'string' ? p.last_assistant_message : null };
  }
  if (ev === 'handback') {
    const message = obj(p.tool_input).message;
    return { ...base, agentId: idOf(p.agent_id), agentType: typeOf(p.agent_type), model: modelOf(p.model), text: typeof message === 'string' ? message : null };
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
  return {
    ...base,
    agentId: idOf(r.agentId),
    agentType: typeOf(r.agentType) || typeOf(obj(p.tool_input).subagent_type),
    model: modelOf(r.resolvedModel),
    text,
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
  };
  /** Phase 1 judges no claim: every `done` item is unchecked. */
  claims: { checked: number; failed: number; unchecked: number };
  blockers: number;
  flags: number;
  /** A `blocker needs-tier` line: the item or target it named. */
  way_up?: { target: string };
  /** False for a team agent whose definition Paradigm does not own: never asked, credited on a non-empty reply, left out of receipt liveness. */
  owned: boolean;
  ingest_ms?: number;
}

export interface NoteUseRow { timestamp: string; run: string; note: string; agent: string; result: NoteStatus; reason?: string }
export interface FlagRow { timestamp: string; run: string; agent_type: string; code: ReceiptCode; target: string; text: string; severity: 'blocker' | 'drawback' }

export interface IngestResult {
  state: ReceiptState;
  run: string;
  /** This call answered with the one question. */
  asked: boolean;
  /** One line of hook JSON for stdout (the SubagentStop block), or null. Fixed text only. */
  output: string | null;
  /** Lines queued for the coordinator. Fixed words, agent type, run id, code and target token only. */
  pending: string[];
  /** The delegation is credited: a parsed receipt with no blocker. */
  credited: boolean;
  /** Nothing was written: an earlier event already ingested this run, or the event carried no receipt and is not the place to ask. */
  skipped: boolean;
}

export interface IngestOptions extends PathForOptions {
  now?: Date;
  /** False: never ask (PARADIGM_RECEIPT_ASK=off). A missing receipt is recorded and left. */
  ask?: boolean;
}

const sessionsDir = (root: string): string => path.join(root, '.paradigm', '.sessions');

/** `<state> <run> <asked> <credit|hold>` on one line, so a shell hook reads it with `read` (_pm_receipt_state). */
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

function writeState(file: string | null, state: ReceiptState, run: string, asked: number, credited: boolean): void {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${state} ${run} ${asked} ${credited ? 'credit' : 'hold'}\n`, 'utf8');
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
 * A reply with no receipt is recorded as `none` and, at SubagentStop only and
 * only for an agent Paradigm owns (isParadigmOwnedAgent), answered once with RECEIPT_ASK_TEXT as a block. Paradigm's own cap is one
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
  const run = prev?.run || `r-${randomBytes(4).toString('hex')}`;
  const skip = (state: ReceiptState): IngestResult => ({ state, run, asked: false, output: null, pending: [], credited: prev?.credited ?? false, skipped: true });

  // One run, one parsed receipt: a later event of the same run adds nothing.
  if (prev?.state === 'parsed') return skip('parsed');
  // A fallback event after the host already delivered this run's stop.
  if (input.event === 'post-agent' && prev) return skip(prev.state);

  const receipt = parseReceipt(input.text);
  // The hand-back call is read, never judged: with no receipt in it, SubagentStop decides.
  if (input.event === 'handback' && !receipt.parsed) return skip(prev?.state ?? 'none');

  const state: ReceiptState = receipt.parsed ? 'parsed' : receipt.present ? 'unparsed' : 'none';
  const alreadyAsked = (prev?.asked ?? 0) >= 1 || input.stopHookActive;
  const owned = isParadigmOwnedAgent(input.agentType);
  const ask = owned && !receipt.parsed && input.event === 'subagent-stop' && !alreadyAsked && opts.ask !== false;
  const tier = tierOf(input.model);
  const agent = input.agentType || 'agent';
  const count = (s: ItemStatus): number => receipt.items.filter((i) => i.status === s).length;
  const wayUp = receipt.blockers.find((b) => b.code === 'needs-tier');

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
    },
    claims: { checked: 0, failed: 0, unchecked: count('done') },
    blockers: receipt.blockers.length,
    flags: receipt.flags.length,
    ...(wayUp ? { way_up: { target: wayUp.target } } : {}),
    owned,
  };

  const pending: string[] = [];
  // A blocker withholds the credit: the work is not done. An owned agent needs a parsed receipt. Any other team agent keeps the pre-9 rule, judged on its real
  // final reply (this event never carries a launch acknowledgement): a non-empty reply is the credit.
  const replied = typeof input.text === 'string' && input.text.trim().length > 0;
  const credited = receipt.blockers.length === 0 && (owned ? receipt.parsed : replied);
  if (receipt.parsed) {
    // A note's reason describes a person's note: it never lands in a repo home.
    const noteHome = effectiveHome(homeOf('note-use', null, readLearningHomeConfig(root)), root, opts);
    const noteRows: NoteUseRow[] = receipt.notes.map((n) => ({
      timestamp, run, note: n.id, agent, result: n.status, ...(n.text && noteHome !== 'repo' ? { reason: n.text } : {}),
    }));
    const flagRows: FlagRow[] = [
      ...receipt.blockers.map((b) => ({ timestamp, run, agent_type: agent, code: b.code, target: b.target, text: b.text, severity: 'blocker' as const })),
      ...receipt.flags.map((f) => ({ timestamp, run, agent_type: agent, code: f.code, target: f.target, text: f.text, severity: 'drawback' as const })),
    ];
    tryAppend('note-use', root, noteRows, opts);
    tryAppend('flags', root, flagRows, opts);
    for (const b of receipt.blockers) {
      if (b.code === 'needs-tier') {
        const up = nextTier(tier);
        pending.push(`${agent} (${tier}) asked to go up on ${b.target}. ${up ? `Re-run with model: ${up}.` : 'Re-run on a higher tier.'}`);
      } else {
        pending.push(`BLOCKER from ${agent} (${run}): ${b.code} ${b.target}. The work is not done; its report has the detail.`);
      }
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
  // A missing receipt is a gap only for an agent that was given the form.
  if (!receipt.parsed && !ask && owned) {
    pending.push(`${agent} (${run}) returned no receipt${alreadyAsked ? ' after being asked once' : ''}. Its claims are unchecked.`);
  }

  row.ingest_ms = Date.now() - started;
  tryAppend('agent-runs', root, [row], opts);
  writeState(file, state, run, ask || alreadyAsked ? 1 : 0, credited);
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
    skipped: false,
  };
}
