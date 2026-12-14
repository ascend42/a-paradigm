/**
 * `paradigm agent` subcommands (src/commands/agent/index.ts) against a temp
 * project and an isolated HOME: list, show, create, sync, roster, bench and
 * activate. Asserts printed output and the .agent / roster.yaml files written.
 *
 * GLOBAL_AGENTS_DIR is resolved from os.homedir() at import time, so HOME is
 * pointed at a temp dir BEFORE the module is imported.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';

const realHome = process.env.HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-agent-home-'));
process.env.HOME = home;
const globalDir = path.join(home, '.paradigm', 'agents');

const {
  agentListCommand,
  agentShowCommand,
  agentCreateCommand,
  agentSyncCommand,
  agentRosterCommand,
  agentBenchCommand,
  agentActivateCommand,
} = await import('../src/commands/agent/index.js');

let root: string;
let cwdSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

const out = () => logSpy.mock.calls.map(c => c.join(' ')).join('\n');
// The command logger also prints a status line; take the last JSON payload.
const lastJson = () => {
  const calls = logSpy.mock.calls.map(c => String(c[0]));
  return JSON.parse(calls.reverse().find(c => c.trimStart().startsWith('{'))!);
};
const projectAgent = (id: string) => path.join(root, '.paradigm', 'agents', `${id}.agent`);
const readAgent = (p: string) => yaml.load(fs.readFileSync(p, 'utf8')) as any;
const roster = () => (yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'roster.yaml'), 'utf8')) as any).active;

function writeGlobal(id: string, extra: Record<string, unknown> = {}) {
  fs.mkdirSync(globalDir, { recursive: true });
  fs.writeFileSync(path.join(globalDir, `${id}.agent`), yaml.dump({
    id, role: `${id} role`, description: `${id} desc`, version: '1.0.0',
    personality: { style: 'rapid', risk: 'balanced', verbosity: 'concise' },
    expertise: [], transferable: [], contexts: {}, created: 'c', updated: 'u', ...extra,
  }));
}

function writeLore(day: string, file: string, data: object) {
  const dir = path.join(root, '.paradigm', 'lore', 'entries', day);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), yaml.dump(data));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-agent-cmd-'));
  fs.rmSync(path.join(home, '.paradigm'), { recursive: true, force: true });
  cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(root);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  cwdSpy.mockRestore();
  logSpy.mockRestore();
  fs.rmSync(root, { recursive: true, force: true });
});

afterAll(() => {
  process.env.HOME = realHome;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('agent create', () => {
  it('writes a project .agent with role defaults and the known personality', async () => {
    await agentCreateCommand('tester');
    const p = readAgent(projectAgent('tester'));
    expect(p).toMatchObject({
      id: 'tester', role: 'Tester agent', version: '1.0.0',
      personality: { style: 'methodical', risk: 'conservative', verbosity: 'concise' },
      expertise: [], contexts: {},
    });
    expect(p.permissions).toBeUndefined();
    expect(out()).toContain('Created agent "tester"');
  });

  it('--global writes under HOME, with --role, --description and --deny-paths', async () => {
    await agentCreateCommand('custom', { global: true, role: 'Custom role', description: 'Mine', denyPaths: 'secrets/**, .env' });
    const p = readAgent(path.join(globalDir, 'custom.agent'));
    expect(p.role).toBe('Custom role');
    expect(p.description).toBe('Mine');
    expect(p.personality.style).toBe('deliberate'); // unknown id falls back
    expect(p.permissions).toEqual({ paths: { deny: ['secrets/**', '.env'] } });
    expect(fs.existsSync(projectAgent('custom'))).toBe(false);
  });

  it('refuses to overwrite an existing agent', async () => {
    await agentCreateCommand('builder', { role: 'First' });
    await agentCreateCommand('builder', { role: 'Second' });
    expect(out()).toContain('already exists');
    expect(readAgent(projectAgent('builder')).role).toBe('First');
  });
});

describe('agent list', () => {
  it('reports when there are no profiles', async () => {
    await agentListCommand({ json: true });
    expect(lastJson()).toEqual({ count: 0, agents: [] });
    await agentListCommand();
    expect(out()).toContain('No .agent profiles found');
  });

  it('merges global and project profiles, project overriding global', async () => {
    writeGlobal('architect');
    writeGlobal('builder');
    await agentCreateCommand('builder', { role: 'Project builder' });
    await agentListCommand({ json: true });
    const res = lastJson();
    expect(res.count).toBe(2);
    expect(res.agents.find((a: any) => a.id === 'builder').role).toBe('Project builder');

    await agentListCommand({ json: true, global: true });
    expect(lastJson().agents.find((a: any) => a.id === 'builder').role).toBe('builder role');

    await agentListCommand({ json: true, project: true });
    expect(lastJson().agents.map((a: any) => a.id)).toEqual(['builder']);
  });

  it('plain output shows top expertise and marks partners that are not installed', async () => {
    writeGlobal('architect', {
      expertise: [{ symbol: '#a', confidence: 0.9, sessions: 2, lastTouch: 't' }],
      partners: [{ id: 'builder' }, { id: 'ghost' }],
    });
    writeGlobal('builder');
    await agentListCommand();
    const text = out();
    expect(text).toContain('#a (90%)');
    expect(text).toMatch(/Partners: builder, ghost/);
    expect(text).toContain('not installed');
  });
});

describe('agent show', () => {
  it('reports a missing agent', async () => {
    await agentShowCommand('nobody', { json: true });
    expect(lastJson()).toEqual({ error: 'Agent "nobody" not found' });
    await agentShowCommand('nobody');
    expect(out()).toContain('Agent "nobody" not found');
  });

  it('prints the full profile: partners, expertise, patterns, contexts, permissions', async () => {
    writeGlobal('reviewer', { partners: [{ id: 'architect' }] });
    writeGlobal('architect', {
      partners: [{ id: 'reviewer', relation: 'pairs' }, { id: 'builder' }, { id: 'ghost' }],
      expertise: Array.from({ length: 22 }, (_, i) => ({ symbol: `#s${i}`, confidence: i / 100, sessions: i, lastTouch: '2026-01-01T00:00:00Z' })),
      transferable: [{ id: 'tp1', description: 'Pattern one', learnedIn: 'p1', appliedIn: ['p2'], successRate: 0.75 }],
      contexts: { myproj: { focus: ['#x'], defaultModel: 'opus', lastActive: '2026-02-02T00:00:00Z', sessionsInProject: 3 } },
      permissions: { paths: { read: ['src'], write: ['tests'], deny: ['.env'] }, tools: { allow: ['Read'], deny: ['Bash'] }, dangerous_actions: ['push'] },
    });
    writeGlobal('builder');

    await agentShowCommand('architect', { json: true });
    expect(lastJson().id).toBe('architect');

    logSpy.mockClear();
    await agentShowCommand('architect');
    const text = out();
    expect(text).toMatch(/reviewer .*reciprocal/);
    expect(text).toMatch(/builder .*pending/);
    expect(text).toMatch(/ghost .*not installed/);
    expect(text).toContain('Expertise (22 symbols)');
    expect(text).toContain('... and 2 more');
    expect(text).toContain('tp1: 75% success');
    expect(text).toContain('myproj: 3 sessions, last active 2026-02-02');
    expect(text).toContain('Model: opus');
    expect(text).toContain('Deny:');
    expect(text).toContain('Requires approval: push');
  });

  it('suggests sync when there is no expertise', async () => {
    await agentCreateCommand('builder');
    logSpy.mockClear();
    await agentShowCommand('builder');
    expect(out()).toContain('No expertise recorded');
  });
});

describe('agent sync', () => {
  it('errors when the project has no lore', async () => {
    await agentSyncCommand('builder');
    expect(out()).toContain('No lore directory found');
    expect(fs.existsSync(projectAgent('builder'))).toBe(false);
  });

  it('dry run on a missing agent writes nothing', async () => {
    writeLore('2026-01-01', 'a.yaml', { symbols_touched: ['#a'] });
    await agentSyncCommand('builder', { dryRun: true });
    expect(out()).toContain('Would create');
    expect(fs.existsSync(projectAgent('builder'))).toBe(false);
  });

  it('builds expertise from lore, blending confidence on repeat symbols', async () => {
    writeLore('2026-01-01', 'a.yaml', { symbols_touched: ['#a', '#b'], confidence: 0.8, timestamp: '2026-01-01T10:00:00Z' });
    writeLore('2026-01-02', 'b.yml', { symbols_touched: ['#a'], confidence: 0.4 });
    writeLore('2026-01-02', 'empty.yaml', { symbols_touched: [] });
    writeLore('2026-01-03', 'bad.yaml', { title: 'no symbols' });
    fs.writeFileSync(path.join(root, '.paradigm', 'lore', 'entries', 'stray.yaml'), 'ignored: true');

    await agentCreateCommand('builder');
    await agentSyncCommand('builder', { json: true });
    const res = lastJson();
    expect(res).toMatchObject({ agentId: 'builder', entriesProcessed: 2, symbolsUpdated: 2, dryRun: false });

    const p = readAgent(projectAgent('builder'));
    const a = p.expertise.find((e: any) => e.symbol === '#a');
    expect(a.sessions).toBe(2);
    expect(a.confidence).toBeCloseTo(0.7 * 0.8 + 0.3 * 0.4);
    expect(a.lastTouch).toBe('2026-01-02'); // falls back to the day directory
    expect(p.expertise.find((e: any) => e.symbol === '#b').confidence).toBe(0.8);
  });

  it('auto-creates a missing agent and --dry-run leaves the saved file untouched', async () => {
    writeLore('2026-01-01', 'a.yaml', { symbols_touched: ['#x'] });
    await agentSyncCommand('newbie');
    expect(out()).toContain('1 symbols updated');
    // Current behaviour: the auto-created profile is saved globally (see the skipped test below).
    const saved = path.join(globalDir, 'newbie.agent');
    expect(readAgent(saved).expertise).toEqual([expect.objectContaining({ symbol: '#x', confidence: 0.5, sessions: 1 })]);

    const before = fs.readFileSync(saved, 'utf8');
    logSpy.mockClear();
    await agentSyncCommand('newbie', { dryRun: true });
    expect(out()).toContain('Dry run');
    expect(fs.readFileSync(saved, 'utf8')).toBe(before);
  });

  // BUG: agentSyncCommand auto-create picks scope 'project' (and mkdirs
  // .paradigm/agents) when no global file exists, but the save step re-derives
  // scope from whether the PROJECT file exists, which it never does for a new
  // agent, so the profile is written to ~/.paradigm/agents instead.
  it.skip('BUG agent-sync-autocreate-scope: auto-created agent is saved in the project it was created for', async () => {
    writeLore('2026-01-01', 'a.yaml', { symbols_touched: ['#x'] });
    await agentSyncCommand('newbie');
    expect(fs.existsSync(projectAgent('newbie'))).toBe(true);
    expect(fs.existsSync(path.join(globalDir, 'newbie.agent'))).toBe(false);
  });

  it('syncs a global-only agent back into the global file', async () => {
    writeGlobal('architect');
    writeLore('2026-01-01', 'a.yaml', { symbols_touched: ['#g'] });
    await agentSyncCommand('architect');
    expect(readAgent(path.join(globalDir, 'architect.agent')).expertise[0].symbol).toBe('#g');
    expect(fs.existsSync(projectAgent('architect'))).toBe(false);
  });
});

describe('agent roster, bench and activate', () => {
  beforeEach(() => {
    writeGlobal('architect', { nickname: 'Arky', attention: { threshold: 0.4 }, expertise: [{ symbol: '#z', confidence: 0.6, sessions: 1, lastTouch: 't' }] });
    writeGlobal('builder');
    writeGlobal('tester');
  });

  it('without a roster every agent is active', async () => {
    await agentRosterCommand({ json: true });
    const res = lastJson();
    expect(res.active.map((a: any) => a.id).sort()).toEqual(['architect', 'builder', 'tester']);
    expect(res.benched).toEqual([]);
    const arch = res.active.find((a: any) => a.id === 'architect');
    expect(arch).toMatchObject({ nickname: 'Arky', threshold: 0.4, expertiseCount: 1 });
  });

  it('bench with no roster writes one with every global agent except the benched one', async () => {
    await agentBenchCommand('builder');
    expect(roster()).toEqual(['architect', 'tester']);
    await agentRosterCommand({ json: true });
    expect(lastJson().benched.map((a: any) => a.id)).toEqual(['builder']);

    logSpy.mockClear();
    await agentRosterCommand();
    expect(out()).toContain('Benched');
    expect(out()).toContain('(Arky)');
    expect(out()).toContain('thr: 0.40');
  });

  it('activate adds back to the roster once, and creates a roster when none exists', async () => {
    await agentBenchCommand('builder');
    await agentActivateCommand('builder');
    await agentActivateCommand('builder');
    expect(roster()).toEqual(['architect', 'builder', 'tester']);

    fs.rmSync(path.join(root, '.paradigm', 'roster.yaml'));
    await agentCreateCommand('local');
    await agentActivateCommand('local');
    expect(roster()).toEqual(['architect', 'builder', 'local', 'tester']);
  });

  it('bench and activate refuse an unknown agent and write no roster', async () => {
    await agentBenchCommand('ghost');
    await agentActivateCommand('ghost');
    expect(out().match(/Agent "ghost" not found/g)).toHaveLength(2);
    expect(fs.existsSync(path.join(root, '.paradigm', 'roster.yaml'))).toBe(false);
  });

  it('plain roster output with no agents says so', async () => {
    fs.rmSync(globalDir, { recursive: true, force: true });
    await agentRosterCommand();
    expect(out()).toContain('No agents found');
  });
});
