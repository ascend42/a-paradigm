// @keeps paradigm_agent list and get show what a 9.0 definition holds, an 8.x profile is labelled with paradigm migrate as the next step, and op expertise is refused as removed
/**
 * `paradigm_agent` ops `list` and `get` (tools/agents.ts through #agent-view)
 * against a temp project and an isolated HOME, and the removed op `expertise`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { handleAgentTool, getAgentToolsList } from './agents.js';
import { removedToolError } from './index.js';
import { LEGACY_TOOL_MAP, REMOVED_TOOL_MAP } from './legacy-tool-map.js';
import { LOCAL_ONLY_OPS } from './families.js';
import { agentView, agentViewLines, agentTierLine, AGENT_8X_FIELDS } from '../utils/agent-view.js';

const realHome = process.env.HOME;
const realProfile = process.env.USERPROFILE;
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agents-view-home-')));
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agents-view-root-')));
const ctx = { rootDir: root } as never;

const DEFINITION = {
  id: 'tester', nickname: 'Tess', role: 'Tester agent', description: 'Writes the checks.', version: '9.0.0',
  purpose: 'You write the checks that prove a change.',
  judges: ['program', 'access'], observe: ['running the tests'], writes: 'tests-only',
  tools: ['Read', 'Bash'], paradigm_tools: ['ripple', 'status'],
  tier: { floor: 'haiku', up_when: ['needs-tier'] }, receipt_checked_by: 'reviewer', max_turns: 120, model: 'haiku',
};
const OLD = {
  id: 'advocate', nickname: 'Jinx', role: 'Advocate agent', description: 'Argues the other side.', version: '1.0.0',
  personality: { style: 'contrarian', risk: 'bold', verbosity: 'concise' },
  expertise: [{ symbol: '#auth', confidence: 0.9, sessions: 4, lastTouch: '2026-01-01T00:00:00Z' }],
  transferable: [], contexts: {},
};

function write(dir: string, profile: Record<string, unknown>) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${profile.id}.agent`), yaml.dump(profile));
}
const run = async (name: string, args: Record<string, unknown> = {}) => JSON.parse((await handleAgentTool(name, args, ctx)).text);

beforeAll(() => {
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  write(path.join(home, '.paradigm', 'agents'), DEFINITION);
  write(path.join(home, '.paradigm', 'agents'), OLD);
  write(path.join(root, '.paradigm', 'agents'), { id: 'local', role: 'Local agent', purpose: 'You do one local thing.', judges: ['file'], writes: 'none' });
});

afterAll(() => {
  if (realHome === undefined) delete process.env.HOME; else process.env.HOME = realHome;
  if (realProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = realProfile;
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm_agent list', () => {
  it('returns the 9.0 fields of a definition, where its file lives, and no 8.x field', async () => {
    const res = await run('paradigm_agent_list');
    expect(res.count).toBe(3);
    const tester = res.agents.find((a: { id: string }) => a.id === 'tester');
    expect(tester).toEqual({
      id: 'tester', nickname: 'Tess', role: 'Tester agent', description: 'Writes the checks.', shape: '9.0',
      purpose: 'You write the checks that prove a change.', judges: ['program', 'access'], observe: ['running the tests'],
      writes: 'tests-only', tier: { floor: 'haiku' }, model: 'haiku',
      max_turns: 120, tools: ['Read', 'Bash'], paradigm_tools: ['ripple', 'status'],
      standing: 'roster', file: '~/.paradigm/agents/tester.agent', scope: 'global',
    });
    expect(res.agents.find((a: { id: string }) => a.id === 'local')).toMatchObject({ shape: '9.0', file: '.paradigm/agents/local.agent', scope: 'project' });
    expect(JSON.stringify(res)).not.toMatch(/personality|topExpertise|transferableCount|projectContexts|confidence/);
  });

  it('lists an 8.x profile labelled as not yet migrated, with paradigm migrate as the next step', async () => {
    const old = (await run('paradigm_agent_list')).agents.find((a: { id: string }) => a.id === 'advocate');
    expect(old).toEqual({
      id: 'advocate', nickname: 'Jinx', role: 'Advocate agent', description: 'Argues the other side.', shape: '8.x',
      standing: 'roster', file: '~/.paradigm/agents/advocate.agent', scope: 'global',
      next_step: 'Not yet migrated to 9.0. Run `paradigm migrate` (a dry run; `--apply` writes).',
    });
  });

  it('with a roster file, lists only the roster', async () => {
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: ['tester'] }));
    try {
      const res = await run('paradigm_agent_list');
      expect(res.agents.map((a: { id: string }) => a.id)).toEqual(['tester']);
      expect(res).toMatchObject({ rosterActive: true, inactiveCount: 2 });
      expect((await run('paradigm_agent_get', { id: 'advocate' })).standing).toBe('bench');
    } finally {
      fs.rmSync(path.join(root, '.paradigm', 'roster.yaml'));
    }
  });
});

describe('paradigm_agent get', () => {
  it('returns the definition by id or nickname, with integrity, and no expertise table', async () => {
    const byNick = await run('paradigm_agent_get', { id: 'Tess' });
    expect(byNick).toMatchObject({ id: 'tester', shape: '9.0', writes: 'tests-only', standing: 'roster', file: '~/.paradigm/agents/tester.agent' });
    expect(byNick.integrity).toBeDefined();
    for (const gone of ['personality', 'expertise', 'transferable', 'contexts']) expect(byNick, gone).not.toHaveProperty(gone);
  });

  it('an 8.x profile comes back labelled, and a missing one says so', async () => {
    const old = await run('paradigm_agent_get', { id: 'advocate' });
    expect(old.shape).toBe('8.x');
    expect(old.next_step).toContain('paradigm migrate');
    expect(old).not.toHaveProperty('expertise');
    expect((await run('paradigm_agent_get', { id: 'nobody' })).error).toContain('not found');
  });
});

describe('paradigm_agent op expertise is removed', () => {
  it('is not a tool, not a handler key, not a local-only op, and a call says nothing replaces it', async () => {
    expect(getAgentToolsList().map((t) => t.name)).not.toContain('paradigm_agent_expertise');
    expect(LEGACY_TOOL_MAP.paradigm_agent_expertise).toBeUndefined();
    expect(REMOVED_TOOL_MAP.paradigm_agent_expertise).toBeNull();
    expect(LOCAL_ONLY_OPS.paradigm_agent).not.toContain('expertise');
    expect(removedToolError('paradigm_agent_expertise')).toBe('paradigm_agent_expertise was removed in Paradigm 9.0 and nothing replaces it.');
    expect((await handleAgentTool('paradigm_agent_expertise', { symbol: '#auth' }, ctx)).handled).toBe(false);
  });
});

describe('a profile with no purpose and no 8.x field', () => {
  it('is shape profile: nothing is pending for it, and a benched marker puts it on the bench', async () => {
    write(path.join(home, '.paradigm', 'agents'), { id: 'advocate2', nickname: 'Jinx', role: 'Advocate', description: 'Argues.', version: '1.0.0', tier: { floor: 'opus', up_when: ['needs-tier'] }, benched: true, attention: { concepts: ['risk'] } });
    try {
      const got = await run('paradigm_agent_get', { id: 'advocate2' });
      expect(got).toMatchObject({ shape: 'profile', standing: 'bench', tier: { floor: 'opus' } });
      // the same file in a project that rosters the agent: the roster entry wins over the marker
      expect(agentView({ id: 'advocate2', role: 'Advocate', benched: true }, { roster: ['advocate2'] })!.standing).toBe('roster');
      expect(got).not.toHaveProperty('next_step');
      const lines = agentViewLines(agentView({ id: 'x', role: 'R', tier: { floor: 'opus' } }, { roster: null })!);
      expect(lines).toEqual(['Role: R', "Tier: opus floor, inherits the session's model", 'Standing: roster', 'Shape: a profile with no 9.0 definition (no purpose, judges or writes).']);
    } finally {
      fs.rmSync(path.join(home, '.paradigm', 'agents', 'advocate2.agent'));
    }
  });

  it('the 8.x field list is the one the migration removes', async () => {
    const steps = fs.readFileSync(path.resolve(__dirname, '../../../paradigm/src/commands/migrate/v9-steps.ts'), 'utf8');
    const m = steps.match(/export const AGENT_FIELDS_REMOVED = \[([^\]]*)\] as const;/);
    expect(m).not.toBeNull();
    expect([...m![1].matchAll(/'([a-z]+)'/g)].map((x) => x[1])).toEqual([...AGENT_8X_FIELDS]);
  });
});

describe('agentView', () => {
  it('never throws on a hand-broken profile and drops fields of the wrong shape', () => {
    expect(agentView(null, { roster: null })).toBeNull();
    expect(agentView({ role: 'no id' }, { roster: null })).toBeNull();
    const odd = agentView({ id: 'odd', role: 7, purpose: 'You do a thing.', judges: 'program', observe: 3, tier: 'high', model: 9 }, { roster: [] });
    expect(odd).toMatchObject({ id: 'odd', shape: '9.0', judges: [], observe: [], writes: 'none', standing: 'bench' });
    expect(odd).not.toHaveProperty('role');
    expect(odd).not.toHaveProperty('tier');
    expect(agentTierLine(odd!)).toBe('no tier set');
    expect(agentViewLines(odd!)).toContain('Judges: nothing listed');
  });
});
