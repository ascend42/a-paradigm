/**
 * The relay (#relay, Paradigm 9.0 phase 1): what agents flagged in their
 * receipts, collected so the same complaint in a dozen wordings is one line.
 *
 * Flags collapse on (code, target) and never on free text. `paradigm relay`,
 * the doctor rows "Relay" and "Receipt liveness" and the SessionStart line all
 * read from here. Everything in this file is read-only except
 * refreshRelayStatus, which receipt ingest calls to rewrite the two-number
 * cache the SessionStart hook reads without starting a process.
 *
 * A flag's free text is stored and never shown: no function here returns it,
 * so no summary, CLI line or hook line can carry agent prose into a prompt.
 * What is shown is the code (a closed list), the target (a token with no
 * space) and agent type names.
 */

import * as path from 'path';
import { readLearningRows, type PathForOptions } from './learning-stores.js';
import { hookStateFile, writeHookState } from './session-state.js';
// Types only: receipt.ts imports this module's refreshRelayStatus at run time.
import type { AgentRunRow, FlagRow } from './receipt.js';
import { claimsStopHold, withholdsCredit } from './receipt-claims.js';

export const RELAY_WINDOW_DAYS = 30;
export const RELAY_BLOCKER_DAYS = 7;
/** A key becomes worth a person's look at 3 flags across 2 sessions (Loid's starting guess, L11). */
export const RELAY_THRESHOLD_COUNT = 3;
export const RELAY_THRESHOLD_SESSIONS = 2;

export interface RelayKey {
  code: string;
  /** As first written (already a token). Keys compare without case. */
  target: string;
  count: number;
  /** How many of them were blocker lines. */
  blockers: number;
  /** Agent types that raised it, `paradigm:` dropped, sorted. */
  agents: string[];
  /** Distinct sessions, joined through agent-runs by run id; a run with no row counts as its own. */
  sessions: number;
  first: string;
  last: string;
  atThreshold: boolean;
}

export interface RelaySummary {
  windowDays: number;
  /** Flag rows in the window. */
  total: number;
  /** Most raised first. */
  keys: RelayKey[];
  /** Blocker lines in the last RELAY_BLOCKER_DAYS days. */
  blockers7d: number;
  thresholdKeys: number;
}

export interface RelayOptions extends PathForOptions {
  days?: number;
  now?: Date;
}

const TOKEN = /^[A-Za-z0-9#$^!~@._:/-]{1,80}$/;
const shown = (v: unknown, fallback: string): string => (typeof v === 'string' && TOKEN.test(v) ? v : fallback);
const since = (now: Date, days: number): number => now.getTime() - days * 86_400_000;
const at = (row: { timestamp?: unknown }): number => (typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : NaN);

/**
 * Collapse flag rows on (code, target). `runSession` maps a run id to its
 * session (from agent-runs); it only feeds the distinct-session count.
 */
export function collapseFlags(rows: readonly FlagRow[], runSession: ReadonlyMap<string, string> = new Map()): RelayKey[] {
  const byKey = new Map<string, { key: RelayKey; agents: Set<string>; sessions: Set<string> }>();
  for (const row of rows) {
    const code = shown(row.code, 'other');
    const target = shown(row.target, '-');
    const id = `${code}\u0000${target.toLowerCase()}`;
    let e = byKey.get(id);
    if (!e) {
      e = { key: { code, target, count: 0, blockers: 0, agents: [], sessions: 0, first: '', last: '', atThreshold: false }, agents: new Set(), sessions: new Set() };
      byKey.set(id, e);
    }
    e.key.count++;
    if (row.severity === 'blocker' && withholdsCredit(row.code)) e.key.blockers++;
    e.agents.add(shown(row.agent_type, 'agent').replace(/^paradigm:/, ''));
    const run = typeof row.run === 'string' ? row.run : '';
    e.sessions.add(runSession.get(run) ?? `run:${run}`);
    const ts = typeof row.timestamp === 'string' && !Number.isNaN(Date.parse(row.timestamp)) ? row.timestamp : '';
    if (ts && (!e.key.first || ts < e.key.first)) e.key.first = ts;
    if (ts && ts > e.key.last) e.key.last = ts;
  }
  const keys = [...byKey.values()].map((e) => ({
    ...e.key,
    agents: [...e.agents].sort(),
    sessions: e.sessions.size,
    atThreshold: e.key.count >= RELAY_THRESHOLD_COUNT && e.sessions.size >= RELAY_THRESHOLD_SESSIONS,
  }));
  return keys.sort((a, b) => b.count - a.count || (a.code + a.target < b.code + b.target ? -1 : 1));
}

/** One run per agent run: its last row wins (a run asked once has two rows). Rows without a run id stand alone. */
function latestRuns(rows: readonly AgentRunRow[]): AgentRunRow[] {
  const byRun = new Map<string, AgentRunRow>();
  let loose = 0;
  for (const row of rows) {
    const run = typeof row.run === 'string' && row.run !== '-' && row.run !== '' ? row.run : `-${loose++}`;
    const prev = byRun.get(run);
    byRun.set(run, prev?.asked && !row.asked ? { ...row, asked: true } : row);
  }
  return [...byRun.values()];
}

function readRuns(root: string, opts: RelayOptions, days: number): AgentRunRow[] {
  const from = since(opts.now ?? new Date(), days);
  return readLearningRows<AgentRunRow>('agent-runs', root, opts).filter((r) => !(at(r) < from));
}

/** The open flags of this project: every flag row in the window, collapsed. Read-only; never throws. */
export function relaySummary(rootDir: string, opts: RelayOptions = {}): RelaySummary {
  const root = path.resolve(rootDir);
  const now = opts.now ?? new Date();
  const days = opts.days ?? RELAY_WINDOW_DAYS;
  let flags: FlagRow[] = [];
  const runSession = new Map<string, string>();
  try {
    const from = since(now, days);
    flags = readLearningRows<FlagRow>('flags', root, opts).filter((r) => !(at(r) < from));
    for (const r of readLearningRows<AgentRunRow>('agent-runs', root, opts)) {
      if (typeof r.run === 'string' && typeof r.session === 'string') runSession.set(r.run, r.session);
    }
  } catch {
    /* a home that cannot be resolved reads as no flags */
  }
  const keys = collapseFlags(flags, runSession);
  const recent = since(now, RELAY_BLOCKER_DAYS);
  return {
    windowDays: days,
    total: flags.length,
    keys,
    blockers7d: flags.filter((f) => f.severity === 'blocker' && withholdsCredit(f.code) && !(at(f) < recent)).length,
    thresholdKeys: keys.filter((k) => k.atThreshold).length,
  };
}

/** `tool-missing paradigm_ripple x12 (builder, tester)` */
export function relayLine(key: RelayKey): string {
  return `${key.code} ${key.target} x${key.count} (${key.agents.join(', ')})`;
}

/** Where the SessionStart hook reads the two numbers from: the machine home's hook state (#session-state), never the workspace. */
export function relayStatusFile(rootDir: string, opts: PathForOptions = {}): string {
  return hookStateFile(rootDir, 'relay-status', opts);
}

/**
 * Rewrite the SessionStart cache: one line, `<blockers in 7 days> <keys at
 * the threshold>`, digits only. Called by receipt ingest after it writes.
 */
export function refreshRelayStatus(rootDir: string, opts: RelayOptions = {}): void {
  const s = relaySummary(rootDir, opts);
  // In the machine home (N2): a count a repository ships is not this machine's count, and no link in the workspace is written through.
  writeHookState(rootDir, 'relay-status', `${s.blockers7d} ${s.thresholdKeys}\n`, opts);
}

export interface ReceiptLiveness {
  windowDays: number;
  /** Runs of Paradigm-owned agents (`paradigm:*`) that returned, one per run. Other team agents are not counted, nor is a run that made no tool call and sent no receipt (`reason: no-work`). */
  returns: number;
  parsed: number;
  /** No receipt, or a form nobody filled in. */
  none: number;
  /** The hook could not run the ingest. */
  unread: number;
  /** Runs that were asked the one question. */
  asked: number;
  /** Runs carrying at least one blocker. */
  withBlocker: number;
  byTier: Record<string, { returns: number; parsed: number }>;
}

/** Receipt return and parse counts over the window. Read-only; never throws. */
export function receiptLiveness(rootDir: string, opts: RelayOptions = {}): ReceiptLiveness {
  const days = opts.days ?? RELAY_WINDOW_DAYS;
  const out: ReceiptLiveness = { windowDays: days, returns: 0, parsed: 0, none: 0, unread: 0, asked: 0, withBlocker: 0, byTier: {} };
  let runs: AgentRunRow[] = [];
  try {
    // Paradigm-owned agents only: any other team agent was never given the form, so its
    // returns without a receipt say nothing about whether receipts are being read.
    runs = latestRuns(readRuns(path.resolve(rootDir), opts, days).filter((r) => (typeof r.owned === 'boolean' ? r.owned : /^paradigm:.+/.test(String(r.agent_type ?? '')))));
  } catch {
    return out;
  }
  for (const r of runs) {
    const state = r.receipt?.state;
    // A run that made no tool call and sent no receipt was a question answered from context: never asked, and not a gap.
    if (r.reason === 'no-work' && state !== 'parsed') continue;
    out.returns++;
    if (state === 'parsed') out.parsed++;
    else if (state === 'unread') out.unread++;
    else out.none++;
    if (r.asked) out.asked++;
    if ((r.blockers ?? 0) > 0) out.withBlocker++;
    const tier = typeof r.tier === 'string' && /^[a-z]{1,12}$/.test(r.tier) ? r.tier : 'unknown';
    const t = (out.byTier[tier] ??= { returns: 0, parsed: 0 });
    t.returns++;
    if (state === 'parsed') t.parsed++;
  }
  return out;
}

export interface RelayDoctorRow {
  name: string;
  status: 'ok' | 'warn' | 'info';
  message: string;
  fix?: string;
}

/**
 * Doctor's two rows. Both are measurements (doctor marks them `measure`), so
 * a `warn` here is shown and never changes what doctor returns. Agent returns
 * above zero with no receipt parsed is the failure line: the instrument every
 * later measure reads is not working.
 */
export function relayDoctorRows(rootDir: string, opts: RelayOptions = {}): RelayDoctorRow[] {
  const relay = relaySummary(rootDir, opts);
  const live = receiptLiveness(rootDir, opts);
  const rows: RelayDoctorRow[] = [];

  if (relay.total === 0) {
    rows.push({ name: 'Relay', status: 'info', message: `no flags from agent receipts in ${relay.windowDays} days` });
  } else {
    const top = relay.keys.slice(0, 3).map(relayLine).join('; ');
    const attention = relay.blockers7d > 0 || relay.thresholdKeys > 0;
    rows.push({
      name: 'Relay',
      status: attention ? 'warn' : 'ok',
      message: `${relay.keys.length} open key${relay.keys.length === 1 ? '' : 's'} (${relay.total} flag${relay.total === 1 ? '' : 's'}, ${relay.windowDays}d) · top: ${top} · blockers in ${RELAY_BLOCKER_DAYS}d: ${relay.blockers7d} · raised ${RELAY_THRESHOLD_COUNT}+ times across ${RELAY_THRESHOLD_SESSIONS}+ sessions: ${relay.thresholdKeys}`,
      ...(attention ? { fix: 'paradigm relay' } : {}),
    });
  }

  if (live.returns === 0) {
    rows.push({ name: 'Receipt liveness', status: 'info', message: `no returns from Paradigm agents recorded in ${live.windowDays} days` });
  } else {
    const tiers = Object.entries(live.byTier).sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, v]) => `${t} ${v.parsed}/${v.returns}`).join(', ');
    // At a level where the Stop hook lets a failed claim pass (none, minimal, or the check turned down), say so: the relay is
    // then its only notice. Only where receipts are read: with none parsed there is no claim to fail.
    const hold = live.parsed > 0 ? claimsStopHold(rootDir) : null;
    const counts = `${live.parsed} of ${live.returns} Paradigm agent returns carried a parsed receipt (${live.windowDays}d) · none ${live.none} · unread ${live.unread} · asked once ${live.asked} · by tier: ${tiers}${!hold || hold.holds ? '' : ` · a failed claim: ${hold.clause}`}`;
    rows.push(live.parsed === 0
      ? {
          name: 'Receipt liveness',
          status: 'warn',
          message: `FAIL: ${counts}`,
          fix: 'Agents are returning and no receipt is read. Check the agent definitions end with the RECEIPT form and that the SubagentStop hook is installed (`paradigm hooks install --claude-code`, or update the plugin).',
        }
      : { name: 'Receipt liveness', status: 'ok', message: counts });
  }
  return rows;
}
