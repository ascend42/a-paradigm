// @covers #default-roster:round-trip seen file
/**
 * The default roster is one list (spec E2, L9). Until 9.0 three arrays held
 * it and a test kept them equal; now two of them are the same object and the
 * generator reads the third from this file's source.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { DEFAULT_ROSTER, TIER_FLOOR_MODELS, isDefaultRosterAgent, tierFloorOf } from './roster.js';
import { DEFAULT_ROSTER as FROM_NOTE_TRIGGERS } from './note-triggers.js';
import { BRIEF_ROLES, ROLE_ITEMS } from './brief-role-items.js';
import { AGENT_TIER_LADDER } from './agent-definition.js';
import { SHIPPED_ROLE_IDS, roleDefinitionFor } from './shipped-agents.js';
import { agentTier } from '../tools/orchestration.js';

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const TEMPLATES = path.join(REPO, 'packages', 'paradigm', 'templates', 'agents');

describe('#default-roster', () => {
  it('is the six, and every other list is this one', () => {
    expect([...DEFAULT_ROSTER]).toEqual(['builder', 'tester', 'reviewer', 'security', 'designer', 'architect']);
    expect(FROM_NOTE_TRIGGERS).toBe(DEFAULT_ROSTER);
    expect(BRIEF_ROLES).toBe(DEFAULT_ROSTER);
    expect(Object.keys(ROLE_ITEMS).sort()).toEqual([...DEFAULT_ROSTER].sort());
    expect([...SHIPPED_ROLE_IDS]).toEqual([...DEFAULT_ROSTER].sort());
    expect(isDefaultRosterAgent('designer')).toBe(true);
    expect(isDefaultRosterAgent('documentor')).toBe(false);
  });

  it('the generator reads the list from this file, and no other source file writes the six out again', () => {
    const generator = fs.readFileSync(path.join(REPO, 'packages', 'paradigm', 'scripts', 'generate-agents.mjs'), 'utf8');
    expect(generator).toContain("'utils', 'roster.ts'");
    expect(generator).not.toMatch(/ROSTER = \[/);
    const literal = /\[\s*'(?:builder|tester|reviewer|security|designer|architect)'(?:\s*,\s*'(?:builder|tester|reviewer|security|designer|architect)'){5}\s*\]/;
    for (const rel of ['packages/paradigm-mcp/src/utils/note-triggers.ts', 'packages/paradigm-mcp/src/utils/brief-role-items.ts', 'packages/paradigm-mcp/src/tools/orchestration.ts', 'packages/paradigm/src/commands/shift.ts', 'packages/paradigm/src/core/project-type.ts', 'packages/paradigm/src/commands/team/types.ts', 'packages/paradigm/src/core/agent-prompts.ts']) {
      expect(fs.readFileSync(path.join(REPO, rel), 'utf8'), rel).not.toMatch(literal);
    }
  });

  it('a tier floor is read from the definition: no table of names', () => {
    expect([...TIER_FLOOR_MODELS]).toEqual([...AGENT_TIER_LADDER]);
    for (const id of DEFAULT_ROSTER) {
      const floor = tierFloorOf(roleDefinitionFor(id));
      expect(floor, id).not.toBeNull();
      expect(agentTier(id)).toBe(floor === 'haiku' ? 'tier-3' : floor === 'sonnet' ? 'tier-2' : 'tier-1');
    }
    expect(agentTier('builder')).toBe('tier-3');
    expect(agentTier('no-such-agent')).toBe('tier-2');
    expect(tierFloorOf({ tier: { floor: 'gpt' } })).toBeNull();
    expect(tierFloorOf({ tier: 'opus' })).toBeNull();
    const orchestration = fs.readFileSync(path.join(REPO, 'packages', 'paradigm-mcp', 'src', 'tools', 'orchestration.ts'), 'utf8');
    expect(orchestration).not.toContain('AGENT_TIERS');
  });
});

// @covers #SyncGlobalCommand:round-trip seen file
describe('the bundled templates (default roster and bench)', () => {
  const files = fs.readdirSync(TEMPLATES).filter((f) => f.endsWith('.agent'));
  const load = (f: string) => yaml.load(fs.readFileSync(path.join(TEMPLATES, f), 'utf8')) as Record<string, unknown>;

  it('every template names its tier floor, so a bench agent installed on request has one', () => {
    expect(files.length).toBeGreaterThanOrEqual(60);
    for (const f of files) expect(tierFloorOf(load(f)), f).not.toBeNull();
  });

  it('no template carries personality, expertise, transferable, contexts or behaviors (spec L4)', () => {
    for (const f of files) {
      const keys = Object.keys(load(f));
      for (const gone of ['personality', 'expertise', 'transferable', 'contexts', 'behaviors']) expect(keys, `${f}: ${gone}`).not.toContain(gone);
    }
  });

  it('a bench template is still a loadable profile: id, description, and what a prompt uses', () => {
    for (const f of files) {
      const p = load(f);
      expect(p.id, f).toBe(f.slice(0, -'.agent'.length));
      expect(typeof p.description, f).toBe('string');
      if (!isDefaultRosterAgent(p.id)) expect(typeof p.role, f).toBe('string');
    }
  });
});
