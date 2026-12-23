/**
 * Team Funnel Telemetry
 *
 * The invocation funnel for agent-team orchestration: INVOKE → EXECUTE →
 * CAPTURE → LEARN. This module owns the INVOKE stage's telemetry — the events
 * that make the team-invocation rate (and the gate classifiers' false-positive
 * rate) measurable, per the Pillar 0 strategy (invocation reliability).
 *
 * Event sources (all append to team-funnel.jsonl in the machine home, scoped
 * learning S2; hooks resolve it with `paradigm internal learn-path`):
 *  - `edit-advisory`  — team-gate hook: a session's (or a subagent's) first
 *                       source edit. Since 8.5.0 it is written for resolved
 *                       sessions and subagents too; `reminded` says whether
 *                       the team reminder went out, `slice` what the ledger
 *                       push delivered, `channel` whether the hook saw it
 *                       before an edit (`edit`) or after a Bash command that
 *                       wrote the file (`bash`). Before 8.5.0 it meant "an unresolved
 *                       session edited source" and carried only `file`.
 *  - `delegation`     — delegation hook: the Agent tool ran. Since 9.0
 *                       `credited` is judged on the real reply: a `paradigm:*`
 *                       agent's must carry a parsed RECEIPT with no blocker
 *                       (#receipt-ingest); any other team agent's must be
 *                       non-empty with no blocker line. `receipt` says what
 *                       was found. Before 9.0 a non-empty response
 *                       was enough, which a background launch acknowledgement
 *                       satisfied. A background agent's credited row is written
 *                       by receipt ingest when the agent stops (source
 *                       `receipt-ingest`); its launch row says `launched`.
 *  - `orchestrated`   — paradigm_orchestrate_inline actually ran
 *  - `solo-declared`  — `paradigm solo <reason>` made bypass a legible choice
 *  - `bypass`         — stop hook found magnitude ≥ threshold with neither
 *                       orchestration nor a solo declaration (recorded even at
 *                       warn severity — telemetry survives the escape hatch);
 *                       once per session
 *  - `stop-block-unresolved` — stop hook blocked on the same violation set again
 *  - `eligible`       — legacy: the retired prompt-gate hook matched a prompt.
 *                       No longer written; old rows still parse and count.
 *
 * `session` is the Claude Code session id. It links a row to a local
 * transcript, so it stays in this machine-home log: never copy it to a repo
 * or user store, and never into text shown to a model.
 *
 * Shell hooks append JSONL directly (house pattern); this module is the typed
 * reader/summarizer plus the writer for CLI/MCP callers. Loid calibrates the
 * gates from this data — advisory tiers graduate to guards only on evidence.
 */

// Relative-path import into bundled paradigm-mcp source (same pattern as core/task-bridge.ts).
import { appendLearningRows, readLearningRows } from '../../../paradigm-mcp/src/utils/learning-stores.js';

export type SoloReason = 'trivial' | 'hotfix' | 'user-directed' | 'exploratory';

export const SOLO_REASONS: SoloReason[] = ['trivial', 'hotfix', 'user-directed', 'exploratory'];

export interface TeamFunnelEvent {
  timestamp: string;
  type: 'eligible' | 'edit-advisory' | 'brief' | 'delegation' | 'orchestrated' | 'solo-declared' | 'bypass' | 'stop-block-unresolved';
  source?: string;
  /** edit-advisory, delegation, bypass: the Claude Code session id (machine home only) */
  session?: string;
  /** eligible (legacy): which classifier keyword matched */
  matched?: string;
  /** edit-advisory: sanitised basename of the file about to be edited, never its path */
  file?: string;
  /** edit-advisory: how the hook saw the change: `edit` before a Write/Edit tool call, `bash` after a shell command wrote the file. Absent on rows from before the shell channel, which were all `edit`. */
  channel?: 'edit' | 'bash' | 'read' | 'start';
  /**
   * brief (9.0): a brief delivered before any write. `channel: read` is the
   * first Read of a source file (the team-gate hook, from the compiled index);
   * `channel: start` is a subagent's start brief (`paradigm internal
   * brief-start`), which also carries `run` and `files`. `kind` is `full`,
   * `none` (the one line "no ledger entry covers this file") or `unscanned`
   * (the line saying the file is not in the scan).
   */
  kind?: 'full' | 'none' | 'unscanned';
  /**
   * edit-advisory and brief (9.0): the channel that delivered the file's brief
   * to this session or subagent run: `read`, `start`, `edit` or `bash`. Absent
   * when none was delivered. On an edit-advisory row it can differ from
   * `channel`: a first write seen by `edit` of a file briefed on `read`.
   */
  delivered?: 'read' | 'start' | 'edit' | 'bash';
  /**
   * edit-advisory (9.0): the brief for this file was delivered before the
   * first write to it in this run. True for `read` and `start`; false for
   * `edit` and `bash` (context added at a write reaches the model after it)
   * and for a first write with no brief at all.
   */
  before_write?: boolean;
  /** edit-advisory and brief (9.0): length of the brief text delivered for this file (a start row: of all its files) */
  brief_chars?: number;
  /** edit-advisory and brief (9.0): the compiled brief index as the hook saw it: `fresh`, `stale` (the file changed after it was built) or `absent` */
  index?: 'fresh' | 'stale' | 'absent';
  /** brief, channel start: the run id the start brief handed the agent (agent-runs `run` when its receipt carried it) */
  run?: string;
  /** brief, channel start: how many files' briefs it carried */
  files?: number;
  /** edit-advisory: the subagent's type from the hook input; absent on the main thread */
  agent_type?: string;
  /** edit-advisory: who the ledger says owns the file */
  owner?: 'explicit' | 'folder' | 'none';
  /** edit-advisory: what the ledger push delivered; absent when no push was attempted (a reminder alone) */
  slice?: 'full' | 'none' | 'unavailable';
  /** edit-advisory: where the slice's edges came from */
  edges?: 'recorded' | 'derived' | 'recorded+derived' | 'none';
  /** edit-advisory: traps and checks placed in the injected text */
  traps?: number;
  checks?: number;
  /** edit-advisory: traps of the file's dependencies placed in the injected text; absent when none */
  dep_traps?: number;
  /** edit-advisory: traps and checks left out of the text as unsafe to show (the sanitiser, the length cap, the check shape rule) */
  dropped?: number;
  /** edit-advisory: why no import edge was derived (`import-edges-not-built`, ...); absent when one was */
  edge_reason?: string;
  /** edit-advisory: length of the injected text */
  chars?: number;
  /** edit-advisory: the team reminder went out. Absent on a pre-8.5 row, which was always a reminder. */
  reminded?: boolean;
  /** delegation: the Agent tool's subagent_type */
  subagent?: string;
  /** delegation: a `paradigm:*` agent whose reply carried a parsed receipt with no blocker, or any other team agent whose real reply was non-empty with no blocker (before 9.0: that returned a response) */
  credited?: boolean;
  /**
   * delegation (9.0), team agents only: `parsed`; `none` (the stop event found
   * no receipt, even after asking once); `uncredited-no-receipt` (no stop event
   * was ingested and the reply itself carried none); `launched` (a background
   * launch acknowledgement, not a reply). Absent on pre-9.0 rows.
   */
  receipt?: 'parsed' | 'none' | 'uncredited-no-receipt' | 'launched';
  /** solo-declared: the structured reason enum */
  reason?: SoloReason;
  /** solo-declared: optional free-text note (Loid clusters these) */
  note?: string;
  /** bypass: the stop hook's magnitude score */
  magnitude?: number;
  /** bypass: human-readable magnitude breakdown */
  reasons?: string;
  /** bypass: severity the check ran at (warn | block) */
  severity?: string;
  /** orchestrated: which orchestrate mode ran */
  mode?: string;
  /** stop-block-unresolved: fingerprint of the violation set, its size, and blocks in a row */
  fingerprint?: string;
  violations?: number;
  consecutive?: number;
}

export interface TeamFunnelSummary {
  /** Window the summary covers, in days */
  windowDays: number;
  /** Legacy prompt-gate rows. Nothing writes them since 8.5.0. */
  eligible: number;
  /** Main-thread first source edits: the top of the funnel since 8.5.0 (pre-8.5 edit-advisory rows count here too). Since 9.0 a session's first write of each file whose brief arrived on a Read counts as one. */
  firstEdits: number;
  /** Subagent first source edits, counted apart: a subagent is never reminded */
  subagentFirstEdits: number;
  /** First source edits (main thread and subagents together) by the channel the hook saw them on. A row without `channel` counts as `edit`. */
  firstEditsByChannel: { edit: number; bash: number };
  /** Rows where the team reminder went out (`reminded: true`, or a pre-8.5 row) */
  reminders: number;
  /** Credited delegations: Agent-tool calls to a team agent that answered */
  delegations: number;
  orchestrated: number;
  soloDeclared: number;
  bypasses: number;
  /** Main-thread first-edit sessions (rows that carry a session id) */
  firstEditSessions: number;
  /** Of those, sessions with a credited delegation or an orchestration row */
  teamSessions: number;
  /** teamSessions / firstEditSessions — per session, how often a session that
   *  edited source used the team. Null until a first-edit row carries a session. */
  sessionInvocationRate: number | null;
  /** orchestrated / (orchestrated + soloDeclared + bypasses) — the pre-8.5
   *  event-count rate. It ignores delegations; kept beside the per-session
   *  rate for one version so the series does not break without notice. */
  invocationRate: number | null;
  /** (orchestrated + soloDeclared) / (orchestrated + soloDeclared + bypasses)
   *  — how often the gate was resolved legibly (team OR declared solo) vs
   *  silently bypassed */
  legibleRate: number | null;
  soloByReason: Record<string, number>;
}

/**
 * Append a funnel event. Non-fatal — telemetry must never break the caller.
 */
export function appendTeamFunnelEvent(
  rootDir: string,
  event: Omit<TeamFunnelEvent, 'timestamp'>,
): void {
  try {
    const entry: TeamFunnelEvent = { timestamp: new Date().toISOString(), ...event };
    appendLearningRows('team-funnel', rootDir, [entry]);
  } catch {
    // Non-fatal — telemetry is advisory.
  }
}

/**
 * Read funnel events, optionally limited to the last `sinceDays` days: the
 * machine home plus the frozen legacy repo log.
 */
export function readTeamFunnelEvents(rootDir: string, sinceDays?: number): TeamFunnelEvent[] {
  try {
    const cutoff = sinceDays !== undefined
      ? Date.now() - sinceDays * 24 * 60 * 60 * 1000
      : undefined;
    return readLearningRows<TeamFunnelEvent>('team-funnel', rootDir)
      .filter((e) => {
        if (!e.type) return false;
        if (cutoff === undefined) return true;
        const t = Date.parse(e.timestamp);
        return !Number.isNaN(t) && t >= cutoff;
      });
  } catch {
    return [];
  }
}

/**
 * Summarize the funnel — the metrics Loid calibrates the gates from.
 */
export function summarizeTeamFunnel(rootDir: string, windowDays = 30): TeamFunnelSummary {
  const events = readTeamFunnelEvents(rootDir, windowDays);

  const eligible = events.filter(e => e.type === 'eligible').length;
  const orchestrated = events.filter(e => e.type === 'orchestrated').length;
  const soloDeclared = events.filter(e => e.type === 'solo-declared').length;
  const bypasses = events.filter(e => e.type === 'bypass').length;
  const credited = events.filter(e => e.type === 'delegation' && e.credited === true);

  const advisories = events.filter(e => e.type === 'edit-advisory');
  const isSubagent = (e: TeamFunnelEvent): boolean => typeof e.agent_type === 'string' && e.agent_type.length > 0;
  // An 8.5 row with no `slice` is a reminder sent after the session's first
  // edit was already counted; a pre-8.5 row has neither field and counts.
  // A 9.0 row with `before_write` is the first write of a file in a run, with
  // or without a push (its brief may have come on a Read): it counts.
  const isFirstEdit = (e: TeamFunnelEvent): boolean => e.slice !== undefined || e.reminded === undefined || e.before_write !== undefined;
  const mainFirstEdits = advisories.filter(e => !isSubagent(e) && isFirstEdit(e));
  const subagentFirstEdits = advisories.filter(e => isSubagent(e) && isFirstEdit(e)).length;
  const reminders = advisories.filter(e => e.reminded === true || e.reminded === undefined).length;
  const allFirstEdits = advisories.filter(isFirstEdit);
  const bashFirstEdits = allFirstEdits.filter(e => e.channel === 'bash').length;

  const sessionsOf = (rows: TeamFunnelEvent[]): Set<string> =>
    new Set(rows.map(e => e.session).filter((s): s is string => typeof s === 'string' && s.length > 0));
  const firstEditSessionIds = sessionsOf(mainFirstEdits);
  const teamSessionIds = sessionsOf([...credited, ...events.filter(e => e.type === 'orchestrated')]);
  let teamSessions = 0;
  for (const id of firstEditSessionIds) if (teamSessionIds.has(id)) teamSessions++;

  const resolved = orchestrated + soloDeclared + bypasses;

  const soloByReason: Record<string, number> = {};
  for (const e of events) {
    if (e.type === 'solo-declared' && e.reason) {
      soloByReason[e.reason] = (soloByReason[e.reason] || 0) + 1;
    }
  }

  return {
    windowDays,
    eligible,
    firstEdits: mainFirstEdits.length,
    subagentFirstEdits,
    firstEditsByChannel: { edit: allFirstEdits.length - bashFirstEdits, bash: bashFirstEdits },
    reminders,
    delegations: credited.length,
    orchestrated,
    soloDeclared,
    bypasses,
    firstEditSessions: firstEditSessionIds.size,
    teamSessions,
    sessionInvocationRate: firstEditSessionIds.size > 0 ? teamSessions / firstEditSessionIds.size : null,
    invocationRate: resolved > 0 ? orchestrated / resolved : null,
    legibleRate: resolved > 0 ? (orchestrated + soloDeclared) / resolved : null,
    soloByReason,
  };
}
