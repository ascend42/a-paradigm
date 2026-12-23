// @covers #internal-commands:entry behind cli:team
/**
 * `paradigm team` subcommands (src/commands/team/index.ts) against a temp
 * project: init, status (plain, --running, --id), handoff, accept, check,
 * history and reset. Asserts printed output and the files under .paradigm/.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import {
  teamInitCommand,
  teamStatusCommand,
  teamHandoffCommand,
  teamAcceptCommand,
  teamCheckCommand,
  teamHistoryCommand,
  teamResetCommand,
} from '../src/commands/team/index.js';

let root: string;
let logSpy: ReturnType<typeof vi.spyOn>;

const out = () => logSpy.mock.calls.map(c => c.join(' ')).join('\n');
const lastJson = () => {
  const calls = logSpy.mock.calls.map(c => String(c[0]));
  return JSON.parse(calls.reverse().find(c => c.trimStart().startsWith('{'))!);
};
const state = () => yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'team-state.yaml'), 'utf8')) as any;
const handoffFiles = () => {
  const dir = path.join(root, '.paradigm', 'handoffs');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};
const writeState = (s: object) =>
  fs.writeFileSync(path.join(root, '.paradigm', 'team-state.yaml'), yaml.dump(s));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-team-cmd-'));
  // Never prompt for models in tests, whatever terminal runs them.
  vi.stubEnv('CLAUDE_CODE', '1');
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  logSpy.mockRestore();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

async function init() {
  await teamInitCommand(root, { json: true });
  return lastJson();
}

describe('team commands before init', () => {
  it.each([
    ['status', () => teamStatusCommand(root, { json: true })],
    ['handoff', () => teamHandoffCommand(root, { to: 'builder', json: true })],
    ['accept', () => teamAcceptCommand(undefined, root, { json: true })],
    ['check', () => teamCheckCommand(root, { json: true })],
    ['history', () => teamHistoryCommand(root, { json: true })],
    ['reset', () => teamResetCommand(root, { json: true })],
  ])('%s reports "Team not configured" as JSON', async (_name, run) => {
    await run();
    expect(lastJson()).toEqual({ error: 'Team not configured' });
  });

  it('plain status tells the user to run team init', async () => {
    await teamStatusCommand(root, {});
    expect(out()).toContain('Run `paradigm team init` first');
  });
});

describe('team init', () => {
  it('writes agents.yaml and an empty team-state.yaml', async () => {
    const res = await init();
    expect(res.success).toBe(true);
    expect(res.path).toBe(path.join(root, '.paradigm', 'agents.yaml'));
    expect(res.agents).toContain('architect');
    const manifest = yaml.load(fs.readFileSync(res.path, 'utf8')) as any;
    expect(manifest.team.name).toBe(`${path.basename(root)}-team`);
    expect(Object.keys(manifest.agents)).toEqual(res.agents);
    expect(state()).toEqual({ current: null, queue: [], recent: [], blocked: [] });
  });

  it('refuses to reinitialize without --force, and --force rewrites', async () => {
    await init();
    await teamInitCommand(root, { json: true });
    expect(lastJson().error).toBe('Team already configured');

    writeState({ current: null, queue: [], recent: [{ agent: 'x', task: 't', result: 'success', timestamp: new Date().toISOString() }], blocked: [] });
    await teamInitCommand(root, { json: true, force: true });
    expect(lastJson().success).toBe(true);
    expect(state().recent).toEqual([]);
  });

  it('plain output lists the available agents', async () => {
    await teamInitCommand(root, {});
    expect(out()).toContain('Team configuration created');
    expect(out()).toContain('architect');
  });
});

describe('team handoff and accept', () => {
  beforeEach(init);

  it('rejects an unknown target agent and lists the available ones', async () => {
    await teamHandoffCommand(root, { to: 'nobody', json: true });
    const res = lastJson();
    expect(res.error).toBe('Unknown agent');
    expect(res.available).toContain('builder');
    expect(handoffFiles()).toEqual([]);
  });

  it('writes a pending handoff from the default agent and records the activity', async () => {
    await teamHandoffCommand(root, { to: 'builder', summary: 'Build the widget', json: true });
    const res = lastJson();
    expect(res).toMatchObject({ success: true, from: 'architect', to: 'builder' });
    expect(handoffFiles()).toEqual([`${res.handoff_id}.yaml`]);
    const saved = yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'handoffs', `${res.handoff_id}.yaml`), 'utf8')) as any;
    expect(saved.status).toBe('pending');
    expect(saved.context.summary).toBe('Build the widget');
    expect(state().recent[0]).toMatchObject({ agent: 'architect', handed_to: 'builder', result: 'success' });
    expect(state().current).toBeNull();
  });

  it('accept with no pending handoffs is an error', async () => {
    await teamAcceptCommand(undefined, root, { json: true });
    expect(lastJson()).toEqual({ error: 'No pending handoffs' });
  });

  it('accept with an unknown id is an error and leaves the handoff pending', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamAcceptCommand('missing-id', root, { json: true });
    expect(lastJson()).toEqual({ error: 'Handoff not found', id: 'missing-id' });
    await teamCheckCommand(root, { json: true });
    expect(lastJson().pending_count).toBe(1);
  });

  it('accept marks the handoff accepted and makes the target the current agent', async () => {
    await teamHandoffCommand(root, { to: 'tester', summary: 'Verify it', json: true });
    const { handoff_id } = lastJson();
    await teamAcceptCommand(handoff_id, root, { note: 'on it', json: true });
    expect(lastJson()).toMatchObject({ success: true, handoff_id, agent: 'tester', from: 'architect' });
    const saved = yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'handoffs', `${handoff_id}.yaml`), 'utf8')) as any;
    expect(saved.status).toBe('accepted');
    expect(saved.acceptance_note).toBe('on it');
    expect(state().current).toMatchObject({ agent: 'tester', task: 'Accepted from architect: Verify it' });
  });

  it('the next handoff comes from the current agent, and plain output names both ends', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamAcceptCommand(undefined, root, {});
    expect(out()).toContain('BUILDER');
    logSpy.mockClear();
    await teamHandoffCommand(root, { to: 'reviewer', summary: 'Review please' });
    expect(out()).toMatch(/From: .*builder/);
    expect(out()).toMatch(/To: .*reviewer/);
  });
});

describe('team status', () => {
  beforeEach(init);

  it('JSON shows the team, the current agent and pending handoffs', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamStatusCommand(root, { json: true });
    const res = lastJson();
    expect(res.team.name).toBe(`${path.basename(root)}-team`);
    expect(res.pending_handoffs).toBe(1);
    expect(res.running_orchestrations).toBe(0);
    expect(res.recent).toHaveLength(1);
  });

  it('plain output renders current, pending, queue, blocked and recent sections', async () => {
    await teamHandoffCommand(root, { to: 'builder', summary: 'A pending handoff', json: true });
    const s = state();
    s.current = { agent: 'tester', task: 'Testing things', started: new Date().toISOString(), symbols_touched: ['#widget'] };
    s.queue = [{ agent: 'reviewer', waiting_for: 'tester', task: 'Review widget' }];
    s.blocked = [{ agent: 'security', reason: 'needs keys' }];
    writeState(s);
    logSpy.mockClear();
    await teamStatusCommand(root, {});
    const text = out();
    expect(text).toContain('TESTER - Testing things');
    expect(text).toContain('Touched: #widget');
    expect(text).toContain('Pending Handoffs:');
    expect(text).toContain('reviewer');
    expect(text).toContain('security');
    expect(text).toContain('needs keys');
    expect(text).toContain('Recent Activity:');
  });

  it('--running lists running and recently completed orchestrations', async () => {
    const dir = path.join(root, '.paradigm', 'orchestrations');
    fs.mkdirSync(dir, { recursive: true });
    const base = { mode: 'faceted', created: new Date().toISOString(), outputFile: 'o.txt', logFile: 'l.txt', artifacts: [] };
    fs.writeFileSync(path.join(dir, 'orch-1.yaml'), yaml.dump({ ...base, id: 'orch-1', task: 'Running job', status: 'running', started: new Date().toISOString() }));
    fs.writeFileSync(path.join(dir, 'orch-2.yaml'), yaml.dump({ ...base, id: 'orch-2', task: 'Finished job', status: 'completed' }));

    await teamStatusCommand(root, { running: true, json: true });
    const res = lastJson();
    expect(res.running.map((o: any) => o.id)).toEqual(['orch-1']);
    expect(res.recently_completed.map((o: any) => o.id)).toEqual(['orch-2']);

    logSpy.mockClear();
    await teamStatusCommand(root, { running: true });
    expect(out()).toContain('Task: Running job');
    expect(out()).toContain('orch-2 - Finished job');

    logSpy.mockClear();
    await teamStatusCommand(root, {});
    expect(out()).toContain('Running Orchestrations:');
  });

  it('--id shows one orchestration in detail, or reports it missing', async () => {
    await teamStatusCommand(root, { id: 'nope', json: true });
    expect(lastJson()).toEqual({ error: 'Orchestration not found', id: 'nope' });

    const dir = path.join(root, '.paradigm', 'orchestrations');
    fs.writeFileSync(path.join(dir, 'orch-9.yaml'), yaml.dump({
      id: 'orch-9', task: 'Detailed job', status: 'completed', mode: 'solo',
      created: '2026-01-01T00:00:00Z', started: '2026-01-01T00:00:01Z', completed: '2026-01-01T00:01:00Z',
      outputFile: 'out.txt', logFile: 'log.txt', error: 'partial failure',
      artifacts: [{ path: 'src/a.ts', action: 'created' }, { path: 'src/b.ts', action: 'modified' }],
      parallelBuilderStats: { usedFilePlan: true, totalSubPhases: 2, totalParallelBuilders: 3, filesCreated: 4 },
      result: { agentsSpawned: 2, totalTokens: { total: 1234 }, totalCost: 0.5, duration_ms: 1500 },
    }));
    await teamStatusCommand(root, { id: 'orch-9', json: true });
    expect(lastJson().task).toBe('Detailed job');

    logSpy.mockClear();
    await teamStatusCommand(root, { id: 'orch-9' });
    const text = out();
    expect(text).toContain('Orchestration: orch-9');
    expect(text).toContain('src/a.ts');
    expect(text).toContain('Parallel builders: 3');
    expect(text).toContain('Total tokens: 1234');
    expect(text).toContain('Total cost: $0.5000');
    expect(text).toContain('Error: partial failure');
    expect(text).toContain('paradigm team diff orch-9');
  });
});

describe('team check', () => {
  beforeEach(init);

  it('a fresh team has no issues', async () => {
    await teamCheckCommand(root, { json: true });
    expect(lastJson()).toEqual({ issues: [], current: null, pending_count: 0 });
    logSpy.mockClear();
    await teamCheckCommand(root, {});
    expect(out()).toContain('No issues found');
  });

  it('flags stale handoffs, blocked agents, long tasks and unknown handoff targets', async () => {
    const old = new Date(Date.now() - 30 * 3600_000).toISOString();
    await teamHandoffCommand(root, { to: 'builder', json: true });
    const id = lastJson().handoff_id;
    const hPath = path.join(root, '.paradigm', 'handoffs', `${id}.yaml`);
    const h = yaml.load(fs.readFileSync(hPath, 'utf8')) as any;
    h.timestamp = old;
    fs.writeFileSync(hPath, yaml.dump(h));

    const s = state();
    s.blocked = [{ agent: 'tester', reason: 'flaky env' }];
    s.current = { agent: 'builder', task: 'Long task', started: new Date(Date.now() - 10 * 3600_000).toISOString(), symbols_touched: [] };
    writeState(s);

    const mPath = path.join(root, '.paradigm', 'agents.yaml');
    const m = yaml.load(fs.readFileSync(mPath, 'utf8')) as any;
    m.agents.architect.handoff_to = [...m.agents.architect.handoff_to, 'ghost'];
    fs.writeFileSync(mPath, yaml.dump(m));

    await teamCheckCommand(root, { json: true });
    const types = lastJson().issues.map((i: any) => i.type).sort();
    expect(types).toEqual(['blocked_agent', 'invalid_handoff', 'long_task', 'stale_handoff']);

    logSpy.mockClear();
    await teamCheckCommand(root, {});
    expect(out()).toContain('Found 4 issue(s)');
    expect(out()).toContain('architect can handoff to unknown agent: ghost');
  });
});

describe('team history', () => {
  beforeEach(init);

  it('merges activities and handoffs newest first and honours --limit', async () => {
    await teamHandoffCommand(root, { to: 'builder', summary: 'first', json: true });
    await teamHandoffCommand(root, { to: 'tester', summary: 'second', json: true });
    await teamHistoryCommand(root, { json: true });
    const res = lastJson();
    expect(res.total).toBe(4); // two activities + two handoffs
    const types = res.timeline.map((e: any) => e.type).sort();
    expect(types).toEqual(['activity', 'activity', 'handoff', 'handoff']);
    const times = res.timeline.map((e: any) => Date.parse(e.timestamp));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    await teamHistoryCommand(root, { json: true, limit: 1 });
    expect(lastJson()).toMatchObject({ total: 4, showing: 1 });

    logSpy.mockClear();
    await teamHistoryCommand(root, { limit: 1 });
    expect(out()).toContain('Showing 1 of 4 entries');
  });

  it('plain output prints handoff and activity lines', async () => {
    await teamHandoffCommand(root, { to: 'builder', summary: 'ship it', json: true });
    logSpy.mockClear();
    await teamHistoryCommand(root, {});
    expect(out()).toContain('Handoff to builder: ship it');
    expect(out()).toContain('handed to builder');
  });
});

describe('team reset', () => {
  beforeEach(init);

  it('refuses while work is pending, without --force', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamResetCommand(root, { json: true });
    expect(lastJson()).toMatchObject({ error: 'Has pending work', pending_handoffs: 1 });
    expect(handoffFiles()).toHaveLength(1);
  });

  it('--force clears state and deletes handoff files', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamResetCommand(root, { json: true, force: true });
    expect(lastJson()).toEqual({ success: true, cleared_handoffs: true });
    expect(state()).toEqual({ current: null, queue: [], recent: [], blocked: [] });
    expect(handoffFiles()).toEqual([]);
  });

  it('resets an idle team without --force and keeps handoff history', async () => {
    await teamHandoffCommand(root, { to: 'builder', json: true });
    await teamAcceptCommand(undefined, root, { json: true });
    const s = state();
    s.current = null;
    writeState(s);
    await teamResetCommand(root, {});
    expect(out()).toContain('Team state reset');
    expect(state().recent).toEqual([]);
    expect(handoffFiles()).toHaveLength(1);
  });
});
