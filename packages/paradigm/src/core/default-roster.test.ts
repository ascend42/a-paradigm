// @covers #default-roster:round-trip seen output
/**
 * Every CLI place that lists a default roster or suggests agents reads the
 * one list (paradigm-mcp utils/roster.ts): what `paradigm shift` and
 * `paradigm agent roster init` write, the default agents manifest, and the
 * model defaults.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ROSTER, tierFloorOf } from '../../../paradigm-mcp/src/utils/roster.js';
import { roleDefinitionFor } from '../../../paradigm-mcp/src/utils/shipped-agents.js';
import { BENCH_SUGGESTIONS, ROSTER_SUGGESTIONS } from './project-type.js';
import { AGENT_MODEL_RECOMMENDATIONS, DEFAULT_AGENTS } from '../commands/team/types.js';
import { getDefaultModel } from './agent-prompts.js';

const SIX = [...DEFAULT_ROSTER].sort();

describe('the default roster in the CLI', () => {
  it('every project type gets the six, and a bench suggestion is never one of them', () => {
    for (const [type, roster] of Object.entries(ROSTER_SUGGESTIONS)) {
      expect([...roster].sort(), type).toEqual(SIX);
      for (const id of BENCH_SUGGESTIONS[type as keyof typeof BENCH_SUGGESTIONS]) expect(SIX, `${type}: ${id}`).not.toContain(id);
    }
  });

  it('the default agents manifest and the model recommendations have one row per roster role', () => {
    expect(Object.keys(DEFAULT_AGENTS).sort()).toEqual(SIX);
    expect(Object.keys(AGENT_MODEL_RECOMMENDATIONS).sort()).toEqual(SIX);
  });

  it("a role's default model is its definition's tier floor, in every place that names one", () => {
    for (const id of DEFAULT_ROSTER) {
      const floor = tierFloorOf(roleDefinitionFor(id));
      expect(floor, id).not.toBeNull();
      expect(DEFAULT_AGENTS[id].defaultModel, id).toBe(floor);
      expect(getDefaultModel(id), id).toBe(floor);
    }
    expect(getDefaultModel('builder')).toBe('haiku');
    expect(getDefaultModel('some-bench-agent')).toBe('sonnet');
  });
});
