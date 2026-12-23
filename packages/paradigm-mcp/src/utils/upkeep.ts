/**
 * #upkeep: the queue of proposals about notes, and the rulings on them
 * (Paradigm 9.0, spec F4 and G1; Loid memo 4 and 5).
 *
 * Only one thing about a note is automatic: going quiet, which is derived and
 * reversible (#note-use). Everything that would change a note's text is a
 * PROPOSAL in `upkeep-queue.jsonl` (user home, per repo). A proposal is never
 * a prompt and never a block. It waits until a person runs `paradigm upkeep`
 * at a terminal, which is the only caller of applyRuling, the only function
 * here that changes a note (through the validating writer, #note-triggers).
 * Agents do not rewrite their own rules: their view arrives as `na` answers
 * and flags, and becomes a proposal.
 *
 * Proposal kinds:
 *   trigger-correction  a note went quiet: its trigger fires where it does not apply
 *   body-revision       a run whose checked claims failed applied exactly one
 *                       note (weak evidence, said so to the person: the
 *                       failure may be unrelated; more than one note is
 *                       confounded and proposes nothing); or a human-confirmed probe broke
 *                       the note in a class term (proposeProbeRevision)
 *   retirement          a note quiet for 60 days, or a second note of the same
 *                       agent with the same context line
 *   new-note            a flag key (code, target) raised 3 or more times
 *                       across 2 or more sessions: fix it as a task, make a
 *                       note with the trigger prefilled, or dismiss it, which
 *                       mutes the key
 *
 * The queue is append-only: `proposal` rows and `ruling` rows. A proposal is
 * open until a ruling names it. The same condition is not proposed twice
 * while open, nor again after a ruling unless newer evidence exists; a
 * dismissed flag key is never proposed again.
 *
 * runUpkeepPass is the non-interactive part (reduce, propose, refresh the
 * SessionStart cache). It spends no model tokens and changes no note.
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { NoteTrigger } from '../types/notebooks.js';
import { appendLearningRows, readLearningRows, type PathForOptions } from './learning-stores.js';
import { readNoteManifest, type NoteManifestRow, type NoteStats } from './note-index.js';
import { formatTriggerItem, globToRegExp, isNoteGlob, NoteWriteError, reviseNote, rosterAgentOf, writeNote, type WriteNoteEnv } from './note-triggers.js';
import { loadNotebookEntriesWithPaths } from './notebook-loader.js';
import { reduceNoteUse } from './note-use.js';
import type { AgentRunRow, FlagRow, NoteUseRow } from './receipt.js';
import { collapseFlags, RELAY_WINDOW_DAYS } from './relay.js';
import { createTask } from './task-loader.js';
import { hookStateFile, writeHookState } from './session-state.js';
import { removeStateFile } from './safe-write.js';

export const RETIRE_AFTER_QUIET_DAYS = 60;

export type ProposalKind = 'trigger-correction' | 'body-revision' | 'retirement' | 'new-note';

/** What a person is told about a body-revision proposal raised from a failed run (evidence.strength `weak`). */
export const WEAK_REVISION_EVIDENCE =
  'weak evidence: a run that applied only this note had a failed receipt claim: this does not show the note is wrong';

export interface UpkeepProposal {
  type: 'proposal';
  /** `up-` and 8 hex characters. */
  id: string;
  /** What the proposal is about, for deduplication: kind, subject, reason. */
  key: string;
  kind: ProposalKind;
  created: string;
  /** The newest evidence behind it. A ruling older than this does not suppress a new proposal. */
  evidence_at: string;
  agent?: string;
  note?: string;
  note_home?: 'repo' | 'user';
  /** new-note: the flag key. */
  code?: string;
  target?: string;
  /** Counts and ids only, plus up to three `na` reasons (agent text, capped at ingest; shown to a person at a terminal and never placed in a prompt). */
  evidence: Record<string, unknown>;
  /** A trigger the ruling may start from, as `kind:value` strings. */
  prefill?: string[];
}

export interface UpkeepRuling {
  type: 'ruling';
  proposal: string;
  key: string;
  ruling: 'trigger-set' | 'kept' | 'revised' | 'retired' | 'task' | 'note' | 'dismissed';
  at: string;
  /** Notes whose earlier note-use rows stop counting (#note-use). */
  reset_notes?: string[];
  /** new-note dismissed: the flag key is never proposed again. */
  mute?: boolean;
  /** What was written: a note id or a task id. */
  wrote?: string;
}

type QueueRow = UpkeepProposal | UpkeepRuling;

export interface UpkeepOptions extends PathForOptions {
  now?: Date;
}

function readQueue(root: string, opts: PathForOptions): QueueRow[] {
  try {
    return readLearningRows<QueueRow>('upkeep-queue', root, opts).filter((r) => r.type === 'proposal' || r.type === 'ruling');
  } catch {
    return [];
  }
}

/** The proposals no ruling has named yet, oldest first. Read-only. */
export function openProposals(rootDir: string, opts: PathForOptions = {}): UpkeepProposal[] {
  const rows = readQueue(path.resolve(rootDir), opts);
  const ruled = new Set(rows.filter((r): r is UpkeepRuling => r.type === 'ruling').map((r) => r.proposal));
  return rows.filter((r): r is UpkeepProposal => r.type === 'proposal' && !ruled.has(r.id));
}

const idOf = (key: string, at: string): string => `up-${createHash('sha1').update(`${key}\n${at}`).digest('hex').slice(0, 8)}`;
const ms = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) || 0 : 0);

export interface ProposeEnv {
  /** The project's files and the symbol index: with them a new-note proposal gets a prefilled trigger. */
  files?: readonly string[];
  index?: WriteNoteEnv['index'];
}

/**
 * Compare the derived state with the queue and append the proposals that are
 * new. Reads note-stats (pass the reducer's result), the note manifest, the
 * note-use and flag logs and agent-runs. Returns the rows it appended.
 */
export function proposeUpkeep(rootDir: string, stats: NoteStats, env: ProposeEnv = {}, opts: UpkeepOptions = {}): UpkeepProposal[] {
  const root = path.resolve(rootDir);
  const now = opts.now ?? new Date();
  const queue = readQueue(root, opts);
  const open = new Set<string>();
  const lastRuling = new Map<string, UpkeepRuling>();
  const ruled = new Set(queue.filter((r): r is UpkeepRuling => r.type === 'ruling').map((r) => r.proposal));
  for (const r of queue) {
    if (r.type === 'proposal' && !ruled.has(r.id)) open.add(r.key);
    if (r.type === 'ruling' && ms(r.at) >= ms(lastRuling.get(r.key)?.at)) lastRuling.set(r.key, r);
  }
  const manifest = readNoteManifest(root, opts)?.notes ?? [];
  const metaOf = new Map(manifest.map((n) => [n.id, n]));
  const candidates: Array<Omit<UpkeepProposal, 'type' | 'id' | 'created'>> = [];

  let useRows: NoteUseRow[] = [];
  let runs: AgentRunRow[] = [];
  let flags: FlagRow[] = [];
  try {
    useRows = readLearningRows<NoteUseRow>('note-use', root, opts);
    runs = readLearningRows<AgentRunRow>('agent-runs', root, opts);
    flags = readLearningRows<FlagRow>('flags', root, opts);
  } catch {
    // an unreadable home proposes nothing from it
  }

  // Quiet notes: a trigger correction now, a retirement after 60 days.
  for (const [id, s] of Object.entries(stats.notes)) {
    if (!s.quiet) continue;
    const meta = metaOf.get(id);
    if (meta?.retired) continue;
    const since = s.quiet_since ?? stats.built;
    const reasons = useRows.filter((r) => r.note === id && r.result === 'na' && typeof r.reason === 'string').slice(-3).map((r) => String(r.reason).slice(0, 120));
    const base = { agent: s.agent, note: id, ...(meta ? { note_home: meta.home } : {}) };
    const counts = { deliveries: s.deliveries, na: s.na, na_runs: s.na_runs, applied: s.applied, quiet_since: since, derived: meta?.derived === true };
    candidates.push({ ...base, key: `trigger-correction|${id}`, kind: 'trigger-correction', evidence_at: since, evidence: { ...counts, ...(reasons.length > 0 ? { na_reasons: reasons } : {}) } });
    if (now.getTime() - ms(since) >= RETIRE_AFTER_QUIET_DAYS * 86_400_000) {
      candidates.push({ ...base, key: `retirement|${id}|quiet`, kind: 'retirement', evidence_at: since, evidence: { ...counts, reason: `quiet for ${RETIRE_AFTER_QUIET_DAYS} days or more` } });
    }
  }

  // Duplicates: two notes of one agent with the same context line. The higher tier, then the newer, is kept.
  const groups = new Map<string, NoteManifestRow[]>();
  for (const n of manifest) {
    if (n.retired || n.tier === 'excluded') continue;
    const k = `${n.agent}\n${n.ctx}`;
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const order = [...list].sort((a, b) => Number(b.tier) - Number(a.tier) || Number(b.compiled) - Number(a.compiled) || ms(b.created) - ms(a.created) || (a.id < b.id ? -1 : 1));
    for (const dup of order.slice(1)) {
      // A founder's note is never proposed for retirement by a count.
      if (dup.tier === 2) continue;
      candidates.push({
        key: `retirement|${dup.id}|duplicate`, kind: 'retirement', agent: dup.agent, note: dup.id, note_home: dup.home,
        evidence_at: dup.created || stats.built, evidence: { reason: 'the same context line as another note of this agent', duplicate_of: order[0].id },
      });
    }
  }

  // A failed run that applied exactly one delivered note. WEAK evidence, and worded so
  // (WEAK_REVISION_EVIDENCE): the failed claim may have nothing to do with the note, and no id
  // links this run to the tester or reviewer run on the same files (spec M), so the join the
  // design asked for (a later independent failure on the same work) cannot be made.
  for (const run of runs) {
    if (!(run.claims?.failed > 0) || typeof run.run !== 'string') continue;
    const applied = useRows.filter((r) => r.run === run.run && r.result === 'applied' && r.delivered !== false);
    if (applied.length !== 1) continue;
    const id = applied[0].note;
    const meta = metaOf.get(id);
    candidates.push({
      key: `body-revision|${id}`, kind: 'body-revision', agent: meta?.agent ?? rosterAgentOf(run.agent_type) ?? undefined, note: id, ...(meta ? { note_home: meta.home } : {}),
      evidence_at: run.timestamp, evidence: { strength: 'weak', run: run.run, failed_claims: run.claims.failed, checked_claims: run.claims.checked, applied_in_run: 1 },
    });
  }

  // Recurring flags, counted from the last ruling on the key.
  const runSession = new Map<string, string>();
  for (const r of runs) if (typeof r.run === 'string' && typeof r.session === 'string') runSession.set(r.run, r.session);
  const from = now.getTime() - RELAY_WINDOW_DAYS * 86_400_000;
  const recent = flags.filter((f) => ms(f.timestamp) >= from);
  for (const k of collapseFlags(recent, runSession)) {
    const key = `new-note|${k.code}|${k.target.toLowerCase()}`;
    const last = lastRuling.get(key);
    if (last?.mute) continue;
    const since = last ? collapseFlags(recent.filter((f) => ms(f.timestamp) > ms(last.at) && f.code === k.code && String(f.target).toLowerCase() === k.target.toLowerCase()), runSession)[0] : k;
    if (!since?.atThreshold) continue;
    const prefill: NoteTrigger[] = [];
    if (/^[#$^!~]/.test(since.target) && env.index?.bySymbol.has(since.target)) prefill.push({ symbol: since.target });
    else if (env.files && /\.[A-Za-z0-9]{1,8}$/.test(since.target) && isNoteGlob(`**/${since.target}`)) {
      const re = globToRegExp(`**/${since.target}`);
      if (env.files.some((f) => re.test(f))) prefill.push({ file: `**/${since.target}` });
    }
    candidates.push({
      key, kind: 'new-note', code: since.code, target: since.target, evidence_at: since.last,
      evidence: { count: since.count, sessions: since.sessions, blockers: since.blockers, agents: since.agents, first: since.first, last: since.last },
      ...(prefill.length > 0 ? { prefill: prefill.map(formatTriggerItem) } : {}),
    });
  }

  const fresh: UpkeepProposal[] = [];
  const created = now.toISOString();
  for (const c of candidates) {
    if (open.has(c.key)) continue;
    const last = lastRuling.get(c.key);
    if (last && (last.mute || ms(last.at) >= ms(c.evidence_at))) continue;
    open.add(c.key);
    fresh.push({ type: 'proposal', id: idOf(c.key, created), created, ...c });
  }
  if (fresh.length > 0) {
    try {
      appendLearningRows('upkeep-queue', root, fresh, opts);
    } catch {
      return [];
    }
  }
  return fresh;
}

/**
 * A human-confirmed probe broke a note (#probe-runs). The break does not
 * rewrite the note: it becomes one `body-revision` proposal, and a person
 * revises, retires or keeps the note with `paradigm upkeep` (spec F4). Carries
 * ids only: the scenario and the failure row, never the scenario's or the
 * reason's text, so a user-home note's prose does not travel. Not proposed
 * twice while one is open for the note. Returns the row it appended, or null.
 */
export function proposeProbeRevision(
  rootDir: string,
  input: { agent: string; note: string; noteHome?: 'repo' | 'user'; scenarioId: string; failureId: string; at?: string },
  opts: UpkeepOptions = {},
): UpkeepProposal | null {
  const root = path.resolve(rootDir);
  const key = `body-revision|${input.note}`;
  const queue = readQueue(root, opts);
  const ruled = new Set(queue.filter((r): r is UpkeepRuling => r.type === 'ruling').map((r) => r.proposal));
  if (queue.some((r) => r.type === 'proposal' && r.key === key && !ruled.has(r.id))) return null;
  const created = (opts.now ?? new Date()).toISOString();
  const proposal: UpkeepProposal = {
    type: 'proposal',
    id: idOf(key, created),
    key,
    kind: 'body-revision',
    created,
    evidence_at: input.at ?? created,
    agent: input.agent,
    note: input.note,
    ...(input.noteHome ? { note_home: input.noteHome } : {}),
    evidence: { probe_break: true, scenario: input.scenarioId, failure: input.failureId },
  };
  try {
    appendLearningRows('upkeep-queue', root, [proposal], opts);
  } catch {
    return null;
  }
  refreshUpkeepStatus(root, opts);
  return proposal;
}

/** Where the SessionStart hook reads the open count from: the machine home's hook state (#session-state), never the workspace. One line of digits. */
export function upkeepStatusFile(rootDir: string, opts: PathForOptions = {}): string {
  return hookStateFile(rootDir, 'upkeep-status', opts);
}

export function refreshUpkeepStatus(rootDir: string, opts: PathForOptions = {}): number {
  const n = openProposals(rootDir, opts).length;
  // In the machine home: a count a repository ships is not this machine's count. Not written: the hook says nothing.
  writeHookState(rootDir, 'upkeep-status', `${n}\n`, opts);
  return n;
}

export interface UpkeepPass {
  stats: NoteStats;
  proposed: UpkeepProposal[];
  open: number;
}

/** Reduce the note-use log, queue what is new, refresh the SessionStart cache. Changes no note. */
export function runUpkeepPass(rootDir: string, env: ProposeEnv = {}, opts: UpkeepOptions = {}): UpkeepPass {
  const stats = reduceNoteUse(rootDir, opts);
  const proposed = proposeUpkeep(rootDir, stats, env, opts);
  return { stats, proposed, open: refreshUpkeepStatus(rootDir, opts) };
}

export interface UpkeepDoctorRow { name: string; status: 'ok' | 'warn' | 'info'; message: string; fix?: string }

/** Doctor's row: present only when the queue is non-empty. A measurement; it never changes what doctor returns. */
export function upkeepDoctorRows(rootDir: string, opts: PathForOptions = {}): UpkeepDoctorRow[] {
  const open = openProposals(rootDir, opts);
  if (open.length === 0) return [];
  const count = (k: ProposalKind): number => open.filter((p) => p.kind === k).length;
  const parts = (['trigger-correction', 'body-revision', 'retirement', 'new-note'] as const).filter((k) => count(k) > 0).map((k) => `${k} ${count(k)}`);
  return [{
    name: 'Upkeep',
    status: 'info',
    message: `${open.length} proposal${open.length === 1 ? '' : 's'} about notes wait for a ruling (${parts.join(', ')}); oldest ${open[0].created.slice(0, 10)}`,
    fix: 'paradigm upkeep (at a terminal)',
  }];
}

/**
 * A note written through the MCP tool that asked for standing only a person
 * grants: a trigger (delivery to agents) or the user home (every project).
 * The note is already stored, untriggered, in the project home; this queues
 * the one `new-note` proposal that carries what was asked for (review H6).
 * `prefill` is the trigger as `kind:value` strings, already validated;
 * `evidence.from` tells this proposal from one raised by a recurring flag.
 * A person rules on it in `paradigm upkeep`.
 */
export function proposeNoteStanding(
  rootDir: string,
  asked: { agent: string; note: string; scope: 'global' | 'project'; trigger: string[]; /** Where the request came from: the MCP add tool (default) or the CLI's `paradigm notebook add` / `notebook trigger` away from a terminal. */ from?: StandingOrigin },
  opts: UpkeepOptions = {},
): UpkeepProposal {
  const root = path.resolve(rootDir);
  const created = (opts.now ?? new Date()).toISOString();
  const key = `new-note|${asked.note}|standing`;
  const proposal: UpkeepProposal = {
    type: 'proposal', id: idOf(key, created), key, kind: 'new-note', created, evidence_at: created,
    agent: asked.agent, note: asked.note, note_home: 'repo',
    evidence: { from: asked.from ?? 'mcp-add', proposed_scope: asked.scope, proposed_trigger: asked.trigger.length },
    ...(asked.trigger.length > 0 ? { prefill: asked.trigger.slice(0, 12) } : {}),
  };
  appendLearningRows('upkeep-queue', root, [proposal], opts);
  refreshUpkeepStatus(root, opts);
  return proposal;
}

/** The origins proposeNoteStanding records in `evidence.from`. */
export const STANDING_ORIGINS = ['mcp-add', 'cli-add', 'cli-trigger'] as const;
export type StandingOrigin = (typeof STANDING_ORIGINS)[number];

/** True for a `new-note` proposal that asks for a note's standing (proposeNoteStanding: the MCP add tool, or the CLI away from a terminal), not one from a recurring flag. */
export function isStandingProposal(p: UpkeepProposal): boolean {
  return p.kind === 'new-note' && typeof p.note === 'string' && (STANDING_ORIGINS as readonly unknown[]).includes(p.evidence?.from);
}

/**
 * Move a note stored in the repository to the user home WITH the trigger a
 * person accepted, through the validating writer (writeNote): the trigger is
 * checked for a user-home note, a refusal (NoteWriteError) changes nothing,
 * and the repository copy is removed only after the home copy is written. If
 * the repository copy cannot be removed the home copy is taken back, so the
 * note never exists twice. The moved note stays `manual` (seeded tier): being
 * accepted in upkeep does not make an agent's note a person's own.
 */
function moveNoteToUserHome(agent: string, noteId: string, trigger: string[], env: WriteNoteEnv): { id: string; lines: string[] } {
  const { entries, paths } = loadNotebookEntriesWithPaths(agent, env.rootDir);
  const loaded = entries.get(noteId);
  const from = paths.get(noteId);
  if (!loaded || !from || loaded.readFrom !== 'project') {
    throw new NoteWriteError('the note was not moved', [`refused: ${agent} has no note ${noteId.slice(0, 80)} in this repository`]);
  }
  const stored = (yaml.load(fs.readFileSync(from, 'utf8')) ?? {}) as Record<string, unknown>;
  const createdBy = (stored.provenance as { createdBy?: unknown } | undefined)?.createdBy;
  const written = writeNote({
    agentId: agent,
    context: String(stored.context ?? ''),
    snippet: String(stored.snippet ?? ''),
    concepts: Array.isArray(stored.concepts) ? stored.concepts.map(String) : [],
    tags: Array.isArray(stored.tags) ? stored.tags.map(String) : [],
    trigger,
    scope: 'global',
    provenance: { source: 'manual', createdBy: typeof createdBy === 'string' ? createdBy : agent },
    home_source: 'explicit',
  }, env);
  try {
    if (!removeStateFile(from, { root: env.rootDir })) throw Object.assign(new Error('not removed'), { code: 'EPERM' });
  } catch (err) {
    try { removeStateFile(written.filePath); } catch { /* said below */ }
    throw new NoteWriteError('the note was not moved', [`refused: the copy in this repository could not be removed (${(err as NodeJS.ErrnoException).code ?? 'error'}), so nothing was left in your home`]);
  }
  return { id: written.entry.id, lines: [...written.lines, `moved to your home (delivered in every project) as ${written.entry.id}; removed from this repository`] };
}

/** What a person decided about one proposal. */
export type RulingChoice =
  /** `home: 'user'`: the note is also MOVED from the repository to the user home (a held `scope: global` note a person accepts). */
  | { action: 'set-trigger'; trigger: string[]; home?: 'user' }
  | { action: 'keep' }
  | { action: 'revise'; snippet: string }
  | { action: 'retire' }
  | { action: 'task' }
  | { action: 'note'; agent: string; context: string; snippet: string; trigger: string[]; scope: 'global' | 'project' }
  | { action: 'dismiss' };

export interface RulingResult {
  ruling: UpkeepRuling;
  lines: string[];
}

/**
 * Apply one ruling and record it. The ONLY function that acts on a proposal,
 * and `paradigm upkeep` its only caller. A change to a note goes through
 * reviseNote or writeNote, so a trigger a person types is validated like any
 * other and a refusal (NoteWriteError) leaves the proposal open.
 */
export async function applyRuling(rootDir: string, proposal: UpkeepProposal, choice: RulingChoice, env: WriteNoteEnv, opts: UpkeepOptions = {}): Promise<RulingResult> {
  const root = path.resolve(rootDir);
  const at = (opts.now ?? new Date()).toISOString();
  const base = { type: 'ruling' as const, proposal: proposal.id, key: proposal.key, at };
  const note = proposal.note;
  const agent = proposal.agent;
  let ruling: UpkeepRuling;
  let lines: string[] = [];
  const needNote = (): { agent: string; note: string } => {
    if (!agent || !note) throw new Error(`proposal ${proposal.id} names no note`);
    return { agent, note };
  };
  switch (choice.action) {
    case 'set-trigger': {
      const n = needNote();
      if (choice.home === 'user') {
        const moved = moveNoteToUserHome(n.agent, n.note, choice.trigger, env);
        lines = moved.lines;
        ruling = { ...base, ruling: 'trigger-set', reset_notes: [moved.id], wrote: moved.id };
        break;
      }
      lines = reviseNote(n.agent, n.note, { trigger: choice.trigger }, env).lines;
      ruling = { ...base, ruling: 'trigger-set', reset_notes: [n.note], wrote: n.note };
      break;
    }
    case 'keep': {
      // Keeping a note as it is confirms its trigger and lets it be delivered again.
      if (proposal.kind !== 'new-note' && proposal.evidence?.derived === true) {
        const n = needNote();
        lines = reviseNote(n.agent, n.note, { confirmTrigger: true }, env).lines;
      }
      ruling = { ...base, ruling: 'kept', ...(note ? { reset_notes: [note] } : {}) };
      break;
    }
    case 'revise': {
      const n = needNote();
      lines = reviseNote(n.agent, n.note, { snippet: choice.snippet }, env).lines;
      ruling = { ...base, ruling: 'revised', reset_notes: [n.note], wrote: n.note };
      break;
    }
    case 'retire': {
      const n = needNote();
      lines = reviseNote(n.agent, n.note, { retire: true }, env).lines;
      ruling = { ...base, ruling: 'retired', wrote: n.note };
      break;
    }
    case 'task': {
      const blurb = `Recurring flag from agent receipts: ${proposal.code ?? 'flag'} ${proposal.target ?? '-'}, raised ${String(proposal.evidence?.count ?? '?')} times across ${String(proposal.evidence?.sessions ?? '?')} sessions. Fix the cause.`;
      const id = await createTask(root, { blurb, priority: 'medium', tags: ['relay', String(proposal.code ?? 'flag')] });
      lines = [`task ${id} created`];
      ruling = { ...base, ruling: 'task', wrote: id };
      break;
    }
    case 'note': {
      // Seeded tier: a note made from a flag is `manual`, never founder.
      const written = writeNote({
        agentId: choice.agent, context: choice.context, snippet: choice.snippet, trigger: choice.trigger, scope: choice.scope,
        concepts: [String(proposal.code ?? 'flag')], tags: ['from-flag'], provenance: { source: 'manual', createdBy: 'upkeep' },
      }, env);
      lines = [...written.lines, `note ${written.entry.id} written`];
      ruling = { ...base, ruling: 'note', wrote: written.entry.id };
      break;
    }
    case 'dismiss': {
      // A dismissed flag key is muted. A dismissed note proposal changes nothing: a quiet note stays quiet.
      ruling = { ...base, ruling: 'dismissed', ...(proposal.kind === 'new-note' ? { mute: true } : {}) };
      break;
    }
  }
  appendLearningRows('upkeep-queue', root, [ruling], opts);
  refreshUpkeepStatus(root, opts);
  return { ruling, lines };
}
