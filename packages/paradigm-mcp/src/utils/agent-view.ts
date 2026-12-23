/**
 * #agent-view: what `paradigm agent list` / `agent show` and `paradigm_agent`
 * ops `list` and `get` say about one `.agent` file.
 *
 * A 9.0 definition (a profile with a one-sentence `purpose`) is shown by what
 * it holds: purpose, judges, observe, writes, tier and model, roster or bench,
 * and where the file lives. A profile with no `purpose` that still carries a
 * field 9.0 removed (AGENT_8X_FIELDS) is an 8.x profile: it still displays, by
 * its id, role and description, labelled as not yet migrated, with
 * `paradigm migrate` as the next step. A profile with neither (a bundled bench
 * agent, or one a person wrote) is shape `profile`: nothing is pending for it.
 * The 8.x fields are never printed.
 *
 * Pure: the caller reads the files and the roster. Imports only
 * agent-definition.ts and roster.ts, so the CLI can import this file directly.
 */

import { readRoleDefinition } from './agent-definition.js';
import { tierFloorOf } from './roster.js';

/**
 * The fields 9.0 removed from every agent Paradigm ships. A profile that still
 * holds one is what `paradigm migrate` rewrites (v9-steps.ts AGENT_FIELDS_REMOVED
 * is the same list; agents-view.test.ts holds the two equal).
 */
export const AGENT_8X_FIELDS = ['personality', 'expertise', 'transferable', 'contexts', 'behaviors'] as const;

/** The next step printed for an 8.x profile. */
export const AGENT_MIGRATE_STEP = 'Not yet migrated to 9.0. Run `paradigm migrate` (a dry run; `--apply` writes).';

export interface AgentViewContext {
  /** The project roster (`.paradigm/roster.yaml` active list), or null when the project has none: then every installed agent is on it. */
  roster: string[] | null;
  /** Where the file lives, as it should be printed (project-relative, or `~/.paradigm/agents/<id>.agent`). */
  file?: string;
  /** `project`, `global`, or `project over global` when both exist. */
  scope?: 'project' | 'global' | 'project over global';
}

export interface AgentView {
  id: string;
  nickname?: string;
  role?: string;
  description?: string;
  /** `9.0` for a definition, `8.x` for a profile `paradigm migrate` has not rewritten, `profile` for one with neither a purpose nor an 8.x field. */
  shape: '9.0' | '8.x' | 'profile';
  purpose?: string;
  judges?: string[];
  observe?: string[];
  writes?: string;
  tier?: { floor: string };
  model?: string;
  max_turns?: number;
  tools?: string[];
  paradigm_tools?: string[];
  /** `roster`: orchestration may dispatch it here. `bench`: installed, handed nothing. */
  standing: 'roster' | 'bench';
  file?: string;
  scope?: AgentViewContext['scope'];
  /** Present only for an 8.x profile. */
  next_step?: string;
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/**
 * The view of one raw `.agent` profile, or null when it has no usable id.
 * Tolerant like readRoleDefinition: a field of the wrong shape is left out and
 * nothing here throws, so an 8.x or hand-edited file still lists.
 */
export function agentView(raw: unknown, ctx: AgentViewContext): AgentView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  // On the bench: the project has a roster and the id is not on it; with no roster, the profile says `benched: true`
  // (the home marker `paradigm migrate --home` writes). A roster entry wins over the flag, as in resolveDispatchableAgents.
  const standing: AgentView['standing'] = (ctx.roster !== null ? !ctx.roster.includes(id) : r.benched === true) ? 'bench' : 'roster';
  const base = {
    id,
    ...(text(r.nickname) ? { nickname: text(r.nickname) } : {}),
    ...(text(r.role) ? { role: text(r.role) } : {}),
  };
  const place = {
    standing,
    ...(ctx.file ? { file: ctx.file } : {}),
    ...(ctx.scope ? { scope: ctx.scope } : {}),
  };
  const def = readRoleDefinition(raw);
  if (!def) {
    const old = AGENT_8X_FIELDS.some((k) => r[k] !== undefined && r[k] !== null);
    const floor = tierFloorOf(raw);
    return {
      ...base,
      ...(text(r.description) ? { description: text(r.description) } : {}),
      shape: old ? '8.x' : 'profile',
      ...(floor ? { tier: { floor } } : {}),
      ...place,
      ...(old ? { next_step: AGENT_MIGRATE_STEP } : {}),
    };
  }
  return {
    ...base,
    description: def.description,
    shape: '9.0',
    purpose: def.purpose,
    judges: def.judges,
    observe: def.observe,
    writes: def.writes,
    ...(def.tier ? { tier: { floor: def.tier.floor } } : {}),
    ...(def.model ? { model: def.model } : {}),
    ...(def.max_turns ? { max_turns: def.max_turns } : {}),
    tools: def.tools,
    paradigm_tools: def.paradigm_tools,
    ...place,
  };
}

/** `haiku floor, runs on haiku` / `sonnet floor, inherits the session's model` / `no tier set`. */
export function agentTierLine(v: AgentView): string {
  const run = v.model ? `runs on ${v.model}` : "inherits the session's model";
  if (!v.tier) return v.model ? run : 'no tier set';
  return `${v.tier.floor} floor, ${run}`;
}

/** The plain lines `paradigm agent show` prints for one view (no colour, no indent). */
export function agentViewLines(v: AgentView): string[] {
  const out: string[] = [];
  if (v.role) out.push(`Role: ${v.role}`);
  if (v.shape !== '9.0') {
    if (v.description) out.push(`Description: ${v.description}`);
    if (v.tier) out.push(`Tier: ${agentTierLine(v)}`);
    out.push(`Standing: ${v.standing}`);
    if (v.file) out.push(`File: ${v.file}${v.scope ? ` (${v.scope})` : ''}`);
    out.push(v.shape === '8.x' ? `Shape: 8.x profile. ${AGENT_MIGRATE_STEP}` : 'Shape: a profile with no 9.0 definition (no purpose, judges or writes).');
    return out;
  }
  out.push(`Purpose: ${v.purpose}`);
  out.push(`Judges: ${v.judges && v.judges.length > 0 ? v.judges.join(', ') : 'nothing listed'}`);
  out.push(`Observes by: ${v.observe && v.observe.length > 0 ? v.observe.join('; ') : 'nothing listed'}`);
  out.push(`Writes: ${v.writes}`);
  out.push(`Tier: ${agentTierLine(v)}`);
  if (v.paradigm_tools && v.paradigm_tools.length > 0) out.push(`Paradigm tools: ${v.paradigm_tools.join(', ')}`);
  out.push(`Standing: ${v.standing}`);
  if (v.file) out.push(`File: ${v.file}${v.scope ? ` (${v.scope})` : ''}`);
  return out;
}
