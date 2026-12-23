/**
 * The body an agent of a role is given, wherever it is launched from
 * (#shipped-agents).
 *
 * `roleBodyFor(id, profile)` is the one lookup behind every prompt a role's
 * wording reaches outside its plugin `.md`: `paradigm_orchestrate_inline`,
 * `paradigm_agent` op `prompt`, #agent-registry's `role`, and the CLI's
 * `paradigm team` prompts. It renders #agent-definition's body from:
 *
 *   1. the loaded `.agent` profile, when it is a 9.0 definition (it has a
 *      one-sentence `purpose`): a project's own definition wins;
 *   2. the definition shipped for the default roster
 *      (generated-agent-definitions.ts, written by generate-agents.mjs from
 *      the same templates as the plugin `.md` files): this is what an 8.x
 *      home profile of one of the six resolves to until it is migrated;
 *   3. nothing: any other agent keeps its profile's `description` or `role`.
 */

import { readRoleDefinition, renderRoleBody, type RoleDefinition } from './agent-definition.js';
import { SHIPPED_ROLE_DEFINITIONS } from './generated-agent-definitions.js';

/** The ids that ship a definition: the default roster of six. */
export const SHIPPED_ROLE_IDS: readonly string[] = Object.freeze(Object.keys(SHIPPED_ROLE_DEFINITIONS).sort());

function shipped(id: string): RoleDefinition | null {
  return Object.prototype.hasOwnProperty.call(SHIPPED_ROLE_DEFINITIONS, id) ? SHIPPED_ROLE_DEFINITIONS[id] : null;
}

/** The definition of a role: the profile's own when it is a 9.0 definition of that id, else the shipped one, else null. */
export function roleDefinitionFor(id: string, profile?: unknown): RoleDefinition | null {
  const own = readRoleDefinition(profile);
  if (own && own.id === id) return own;
  return shipped(id);
}

/** The body for a role, or null when the role has no 9.0 definition. */
export function roleBodyFor(id: string, profile?: unknown): string | null {
  const def = roleDefinitionFor(id, profile);
  return def ? renderRoleBody(def).trimEnd() : null;
}

/** One sentence: what the role is for. Null when the role has no 9.0 definition. */
export function rolePurposeFor(id: string, profile?: unknown): string | null {
  return roleDefinitionFor(id, profile)?.purpose ?? null;
}
