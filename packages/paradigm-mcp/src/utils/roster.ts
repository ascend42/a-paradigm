/**
 * #default-roster: the one list of the default roster (spec E2, L9).
 *
 * builder, tester, reviewer, security, designer, architect. Every place that
 * lists a default roster or suggests agents reads this file:
 *   - note delivery and triggers (note-triggers.ts re-exports DEFAULT_ROSTER);
 *   - the brief items table (brief-role-items.ts BRIEF_ROLES);
 *   - the definition generator (packages/paradigm/scripts/generate-agents.mjs
 *     parses the array literal below, so keep it one line of quoted ids);
 *   - `paradigm shift` and `paradigm agent roster` (core/project-type.ts),
 *     the default agents manifest (commands/team/types.ts), and the
 *     orchestration tools.
 * Each role's model floor is not listed here: it is `tier.floor` in the
 * role's definition (packages/paradigm/templates/agents/<id>.agent, read
 * through #shipped-agents), and tierFloorOf reads it from any profile.
 *
 * Every other agent ("the bench") stays installable and can be dispatched in
 * a project that rosters it (`paradigm agent activate <id>`). It is handed NO
 * note and no brief items in 9.0, activated or not: the note index and the
 * items table are built for these six only. The note writers say so.
 *
 * Imports nothing, so a hook-time command or a generator can load it alone.
 */

/** The default roster. Order is the order a person reads it in; sort a copy when order must not matter. */
export const DEFAULT_ROSTER = ['builder', 'tester', 'reviewer', 'security', 'designer', 'architect'] as const;
export type RosterAgent = (typeof DEFAULT_ROSTER)[number];

/** True for an id on the default roster. */
export function isDefaultRosterAgent(id: unknown): id is RosterAgent {
  return typeof id === 'string' && (DEFAULT_ROSTER as readonly string[]).includes(id);
}

/** The model names a definition's `tier.floor` may hold, lowest first. Equal to AGENT_TIER_LADDER (a test holds it). */
export const TIER_FLOOR_MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const;
export type TierFloorModel = (typeof TIER_FLOOR_MODELS)[number];

/**
 * `tier.floor` of a raw `.agent` profile or a definition, or null when it has
 * none (an 8.x profile). Tolerant: any other shape is null.
 */
export function tierFloorOf(raw: unknown): TierFloorModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const tier = (raw as { tier?: unknown }).tier;
  if (!tier || typeof tier !== 'object' || Array.isArray(tier)) return null;
  const floor = (tier as { floor?: unknown }).floor;
  return (TIER_FLOOR_MODELS as readonly unknown[]).includes(floor) ? (floor as TierFloorModel) : null;
}
