// @keeps a home profile marked benched by the 9.0 migration never removes an agent a project rosters, and activate brings one back without a hand edit
/**
 * A migrated home (a shipped agent off the default roster carries
 * `benched: true`) against three projects: one that rosters the agent, one
 * with no roster, and one that activates it. HOME is a temp directory.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { handleAgentTool } from './agents.js';
import { suggestAgentsForTask } from './orchestration.js';
import { resolveDispatchableAgents } from '../utils/agent-registry.js';
import { loadProjectRoster } from '../utils/agent-loader.js';

const realHome = process.env.HOME;
const realProfile = process.env.USERPROFILE;
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-roster-home-')));
const project = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-roster-root-')));
const roots: string[] = [];

function agent(profile: Record<string, unknown>) {
  const dir = path.join(home, '.paradigm', 'agents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${profile.id}.agent`), yaml.dump(profile));
}
function rooted(roster?: string[]): string {
  const root = project();
  roots.push(root);
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  if (roster) fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: roster }));
  return root;
}

beforeAll(() => {
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  agent({ id: 'builder', role: 'Builder agent', description: 'Builds.', version: '9.0.0', purpose: 'You build.', writes: 'project' });
  // What `paradigm migrate --home --apply` leaves for shipped agents off the default roster.
  agent({ id: 'advocate', role: 'Advocate agent', description: 'Argues the other side.', version: '1.0.0', tier: { floor: 'opus' }, benched: true, attention: { concepts: ['counterargument', 'objection'] } });
  agent({ id: 'composer', role: 'Composer agent', description: 'Writes music.', version: '1.0.0', tier: { floor: 'sonnet' }, benched: true });
});

afterAll(() => {
  if (realHome === undefined) delete process.env.HOME; else process.env.HOME = realHome;
  if (realProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = realProfile;
  fs.rmSync(home, { recursive: true, force: true });
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

describe('a benched home profile and the project roster', () => {
  it('a project whose roster lists the agent dispatches it', () => {
    const root = rooted(['builder', 'advocate']);
    const r = resolveDispatchableAgents(root);
    expect(Object.keys(r.agents).sort()).toEqual(['advocate', 'builder']);
    expect(r.undispatchable).toEqual([]);
    expect(suggestAgentsForTask('find the counterargument and each objection', r.agents).map((s) => s.name)).toContain('advocate');
  });

  it('a project with no roster does not dispatch or suggest it', () => {
    const root = rooted();
    const r = resolveDispatchableAgents(root);
    expect(Object.keys(r.agents)).toEqual(['builder']);
    expect(r.undispatchable).toEqual(expect.arrayContaining([{ name: 'advocate', reason: 'benched' }]));
    expect(suggestAgentsForTask('find the counterargument and each objection', r.agents).map((s) => s.name)).not.toContain('advocate');
  });

  it('activate in a project with no roster writes a roster that brings back that agent and no other benched one', async () => {
    const root = rooted();
    const res = JSON.parse((await handleAgentTool('paradigm_agent_activate', { id: 'advocate' }, { rootDir: root } as never)).text);
    expect(res).toMatchObject({ id: 'advocate', addedToRoster: true, rosterCount: 2 });
    expect(loadProjectRoster(root)).toEqual(['advocate', 'builder']);
    const r = resolveDispatchableAgents(root);
    expect(Object.keys(r.agents).sort()).toEqual(['advocate', 'builder']);
    expect(r.undispatchable).toEqual([]);
  });

  it('activate of an agent that is not benched, with no roster, writes nothing', async () => {
    const root = rooted();
    await handleAgentTool('paradigm_agent_activate', { id: 'builder' }, { rootDir: root } as never);
    expect(loadProjectRoster(root)).toBeNull();
  });

  it('bench in a project with no roster does not roster the benched home agents', async () => {
    const root = rooted();
    agent({ id: 'tester', role: 'Tester agent', description: 'Tests.', version: '9.0.0', purpose: 'You test.', writes: 'tests-only' });
    try {
      await handleAgentTool('paradigm_agent_bench', { id: 'tester' }, { rootDir: root } as never);
      expect(loadProjectRoster(root)).toEqual(['builder']);
    } finally {
      fs.rmSync(path.join(home, '.paradigm', 'agents', 'tester.agent'));
    }
  });
});
